import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, transactionOptions } from './prisma.service';

export type CapsuleStatusName = 'DRAFT' | 'SEALED' | 'UNLOCKED';
export type LockedCapsule = {
  id: string;
  ownerId: string;
  title: string;
  status: CapsuleStatusName;
  scheduledSealAt: Date | null;
  sealedAt: Date | null;
  unlockedAt: Date | null;
  lastSealError: string | null;
};
export type CapsuleLockContext = {
  /** `null` when the capsule does not exist. */
  capsule: LockedCapsule | null;
  /** Runs after the transaction commits. Never runs on rollback. */
  afterCommit(callback: () => void | Promise<void>): void;
};

type Entry = { tail: Promise<void>; refs: number };
type LockedRow = { id: string; owner_id: string; title: string; status: CapsuleStatusName; scheduled_seal_at: Date | null;
  sealed_at: Date | null; unlocked_at: Date | null; last_seal_error: string | null };

/**
 * One mutation boundary per capsule. Layer 1 queues callers in this process (FIFO, ref-counted so the map
 * cannot leak). Layer 2 holds a row lock inside a transaction so a second API process stays serialized too.
 */
@Injectable()
export class CapsuleLockService {
  private readonly logger = new Logger(CapsuleLockService.name);
  private readonly queues = new Map<string, Entry>();

  constructor(private readonly db: PrismaService) {}

  get activeKeys() { return this.queues.size; }

  async withCapsule<T>(capsuleId: string, work: (tx: Prisma.TransactionClient, ctx: CapsuleLockContext) => Promise<T>) {
    return this.exclusive(capsuleId.toLowerCase(), async () => {
      const callbacks: (() => void | Promise<void>)[] = [];
      const result = await this.db.$transaction(async tx => {
        const [row] = await tx.$queryRaw<LockedRow[]>`
          SELECT id, owner_id, title, status::text AS status, scheduled_seal_at, sealed_at, unlocked_at, last_seal_error
          FROM capsules WHERE id = ${capsuleId}::uuid FOR NO KEY UPDATE`;
        return work(tx, {
          capsule: row ? { id: row.id, ownerId: row.owner_id, title: row.title, status: row.status, scheduledSealAt: row.scheduled_seal_at,
            sealedAt: row.sealed_at, unlockedAt: row.unlocked_at, lastSealError: row.last_seal_error } : null,
          afterCommit: callback => { callbacks.push(callback); },
        });
      }, transactionOptions);
      // Keep delivery in commit order and exclude newly revoked sockets before the next mutation.
      for (const callback of callbacks) {
        try { await callback(); }
        catch (error) { this.logger.error({ capsuleId, errorName: error instanceof Error ? error.name : typeof error }, 'afterCommit hook failed'); }
      }
      return result;
    });
  }

  private async exclusive<T>(key: string, run: () => Promise<T>) {
    let entry = this.queues.get(key);
    if (!entry) { entry = { tail: Promise.resolve(), refs: 0 }; this.queues.set(key, entry); }
    entry.refs++;
    const previous = entry.tail;
    let release!: () => void;
    entry.tail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try { return await run(); }
    finally {
      release();
      if (--entry.refs === 0) this.queues.delete(key);
    }
  }
}

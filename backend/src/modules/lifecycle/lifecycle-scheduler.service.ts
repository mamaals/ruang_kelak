import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { CONFIG, Config } from '../../common/config/env';
import { prismaErrorCode } from '../../common/db-errors';
import { PrismaService } from '../../common/prisma.service';
import { CapsuleLifecycleService } from './lifecycle.service';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class LifecycleSchedulerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(LifecycleSchedulerService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(private readonly db: PrismaService, private readonly lifecycle: CapsuleLifecycleService,
    @Inject(CONFIG) private readonly config: Config) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.config.lifecycleReconcileIntervalMs).unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    return this.running;
  }

  async reconcile(now = new Date()) {
    const drafts = await this.db.capsule.findMany({
      where: { status: 'DRAFT', scheduledSealAt: { lte: now }, lastSealError: null },
      select: { id: true }, orderBy: { id: 'asc' },
    });
    for (const { id } of drafts) {
      try { await this.lifecycle.sealCapsule(id, { type: 'SYSTEM' }, now); }
      catch (error) { this.logFailure(error, id); }
    }

    const sealed = await this.db.capsule.findMany({
      where: { status: 'SEALED', unlockPolicy: { conditions: { some: { OR: [
        { nodeType: 'TIME', unlockAt: { lte: now } },
        { nodeType: 'DEPENDENCY', dependencyCapsule: { status: 'UNLOCKED' } },
      ] } } } },
      select: { id: true }, orderBy: { id: 'asc' },
    });
    for (const { id } of sealed) {
      try { await this.lifecycle.evaluateAndUnlock(id, now); }
      catch (error) { this.logFailure(error, id); }
    }
  }

  cleanupExpiredRefreshTokens(now = new Date()) {
    const cutoff = new Date(now.getTime() - RETENTION_MS);
    return this.db.refreshToken.deleteMany({ where: { OR: [{ expiresAt: { lte: cutoff } }, { revokedAt: { lte: cutoff } }] } });
  }

  private tick() {
    if (this.running) return;
    const now = new Date();
    this.running = Promise.allSettled([this.reconcile(now), this.cleanupExpiredRefreshTokens(now)])
      .then(results => {
        for (const result of results) if (result.status === 'rejected') this.logFailure(result.reason);
      }).finally(() => { this.running = undefined; });
  }

  private logFailure(error: unknown, capsuleId?: string) {
    this.logger.error({ capsuleId, prismaCode: prismaErrorCode(error), errorName: error instanceof Error ? error.name : typeof error },
      'Lifecycle reconciliation failed');
  }
}

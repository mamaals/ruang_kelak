import { Injectable } from '@nestjs/common';
import { Capsule, Prisma } from '@prisma/client';
import { CapsuleLockService } from '../../common/capsule-lock.service';
import { isCheckViolation, prismaErrorCode } from '../../common/db-errors';
import { ApiError } from '../../common/errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { CapsuleAuthzService, CapsuleRole } from './capsule-authz.service';
import { ListCapsulesQuery } from './capsules.dto';

export type CapsuleSummary = {
  id: string; title: string; role: CapsuleRole; status: Capsule['status'];
  openingSummary: { kind: 'UNSET' | 'TIME' | 'CONDITIONAL'; unlockAt: string | null };
  updatedAt: Date; createdAt: Date;
};

const invalidTitle = () => new ApiError('VALIDATION_ERROR', 'Request validation failed', 400,
  [{ field: 'title', message: 'title is invalid' }]);

/** Phase 3 attaches orphan-media cleanup here without touching the delete flow. */
export const onDraftDeleted: (tx: Prisma.TransactionClient, capsuleId: string) => Promise<void> = async () => {};

@Injectable()
export class CapsulesService {
  constructor(private readonly db: PrismaService, private readonly locks: CapsuleLockService,
    private readonly authz: CapsuleAuthzService) {}

  async create(userId: string, title: string) {
    const capsule = await this.guarded(() => this.db.capsule.create({ data: { ownerId: userId, title } })
      .catch((error: unknown) => {
        if (prismaErrorCode(error) === 'P2003') throw new ApiError('UNAUTHORIZED', 'Authentication required', 401);
        throw error;
      }));
    return this.detail(capsule, 'OWNER');
  }

  async list(userId: string, query: ListCapsulesQuery) {
    const { scope, status, search, sort, page, limit } = query;
    const where: Prisma.CapsuleWhereInput = { ownerId: userId, ...(status ? { status } : {}) };
    if (search) {
      // Prisma uses ILIKE for contains; escape pattern characters so search stays literal.
      where.title = { contains: search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' };
    }
    const [field, direction] = sort.split(':') as ['updatedAt' | 'createdAt' | 'title', 'asc' | 'desc'];
    const ownedWhere = { ownerId: userId };
    const [total, rows, ownedCount] = scope === 'shared'
      ? [0, [] as Capsule[], await this.db.capsule.count({ where: ownedWhere })]
      : await this.db.$transaction(async tx => {
        const total = await tx.capsule.count({ where });
        const ownedCount = status || search ? await tx.capsule.count({ where: ownedWhere }) : total;
        const skip = (page - 1) * limit;
        const rows = skip >= total ? [] : await tx.capsule.findMany({
          where, orderBy: [{ [field]: direction }, { id: 'asc' }], skip, take: limit,
        });
        return [total, rows, ownedCount] as const;
      }, { ...transactionOptions, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
    return {
      items: rows.map(row => this.summary(row, 'OWNER')),
      counts: { all: ownedCount, owned: ownedCount, shared: 0, invitations: 0 },
      pagination: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 && totalPages > 0 },
    };
  }

  async get(userId: string, capsuleId: string) {
    const capsule = await this.db.capsule.findUnique({ where: { id: capsuleId } });
    const role = this.authz.authorize(capsule, userId, 'view');
    return this.detail(capsule as Capsule, role);
  }

  async rename(userId: string, capsuleId: string, title: string) {
    const capsule = await this.guarded(() => this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      this.authz.authorize(ctx.capsule, userId, 'rename');
      return tx.capsule.update({ where: { id: capsuleId }, data: { title } });
    }));
    return this.detail(capsule, 'OWNER');
  }

  async deleteDraft(userId: string, capsuleId: string) {
    await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      this.authz.authorize(ctx.capsule, userId, 'delete');
      await onDraftDeleted(tx, capsuleId);
      await tx.capsule.delete({ where: { id: capsuleId } });
    });
  }

  private async guarded<T>(work: () => Promise<T>) {
    try { return await work(); }
    catch (error) {
      if (isCheckViolation(error)) throw invalidTitle();
      throw error;
    }
  }

  private summary(row: Capsule, role: CapsuleRole): CapsuleSummary {
    return { id: row.id, title: row.title, role, status: row.status, openingSummary: { kind: 'UNSET', unlockAt: null },
      updatedAt: row.updatedAt, createdAt: row.createdAt };
  }

  private detail(row: Capsule, role: CapsuleRole) {
    const { updatedAt, createdAt, ...rest } = this.summary(row, role);
    return { ...rest, scheduledSealAt: row.scheduledSealAt, sealedAt: row.sealedAt, unlockedAt: row.unlockedAt,
      createdAt, updatedAt, capabilities: this.authz.capabilities(role, row.status) };
  }
}

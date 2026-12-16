import { Injectable } from '@nestjs/common';
import { Capsule, Prisma } from '@prisma/client';
import { CapsuleLockService } from '../../common/capsule-lock.service';
import { isCheckViolation, prismaErrorCode } from '../../common/db-errors';
import { ApiError } from '../../common/errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { recordActivity } from '../activity/activity.service';
import { RealtimeEventsService } from '../collaboration/realtime-events.service';
import { lockPolicyGraph } from '../lifecycle/policy-store';
import { orphanCapsuleAssets } from '../media/media.service';
import { actionableInvitations } from '../sharing/sharing.queries';
import { CapsuleAuthzService, CapsuleRole, recipientAccess, sharedCapsuleAccess } from './capsule-authz.service';
import { ListCapsulesQuery } from './capsules.dto';

export type CapsuleSummary = {
  id: string; title: string; role: CapsuleRole; status: Capsule['status'];
  openingSummary: { kind: 'UNSET' | 'TIME' | 'CONDITIONAL'; unlockAt: string | null };
  updatedAt: Date; createdAt: Date; memberCount: number;
};

const activeMemberCount = { select: { members: { where: { status: 'ACTIVE' } } } } satisfies Prisma.CapsuleCountOutputTypeDefaultArgs;
const openingPolicy = {
  select: { conditions: {
    where: { OR: [{ parentId: null }, { nodeType: 'TIME' }] },
    select: { parentId: true, nodeType: true, unlockAt: true },
  } },
} satisfies Prisma.UnlockPolicyDefaultArgs;
type CapsuleWithOpening = Capsule & Prisma.CapsuleGetPayload<{ include: { unlockPolicy: typeof openingPolicy } }>;

function openingSummary(policy: CapsuleWithOpening['unlockPolicy'] | undefined): CapsuleSummary['openingSummary'] {
  const root = policy?.conditions.find(node => node.parentId === null);
  if (!policy || !root) return { kind: 'UNSET', unlockAt: null };
  if (root.nodeType === 'TIME') return { kind: 'TIME', unlockAt: root.unlockAt?.toISOString() ?? null };
  const firstTime = policy.conditions.reduce<Date | null>((first, node) =>
    node.nodeType === 'TIME' && node.unlockAt && (!first || node.unlockAt < first) ? node.unlockAt : first, null);
  return { kind: 'CONDITIONAL', unlockAt: firstTime?.toISOString() ?? null };
}

const repeatableRead = { ...transactionOptions, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };

const invalidTitle = () => new ApiError('VALIDATION_ERROR', 'Request validation failed', 400,
  [{ field: 'title', message: 'title is invalid' }]);

export const onDraftDeleted = orphanCapsuleAssets;

@Injectable()
export class CapsulesService {
  constructor(private readonly db: PrismaService, private readonly locks: CapsuleLockService,
    private readonly authz: CapsuleAuthzService, private readonly events: RealtimeEventsService) {}

  async create(userId: string, title: string) {
    const capsule = await this.guarded(() => this.db.$transaction(async tx => {
      const created = await tx.capsule.create({ data: { ownerId: userId, title } });
      await recordActivity(tx, { capsuleId: created.id, actorId: userId, action: 'CAPSULE_CREATED' });
      return created;
    }, transactionOptions)
      .catch((error: unknown) => {
        if (prismaErrorCode(error) === 'P2003') throw new ApiError('UNAUTHORIZED', 'Authentication required', 401);
        throw error;
      }));
    return this.detail(capsule, 'OWNER');
  }

  async list(userId: string, query: ListCapsulesQuery) {
    const { scope, status, search, sort, page, limit } = query;
    const [field, direction] = sort.split(':') as ['updatedAt' | 'createdAt' | 'title', 'asc' | 'desc'];
    return this.db.$transaction(async tx => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      const membership = { userId, status: 'ACTIVE' } as const;
      const recipient = recipientAccess(userId, user?.email);
      const ownedWhere = { ownerId: userId };
      const sharedWhere = sharedCapsuleAccess(userId, user?.email);
      const scopeWhere = scope === 'owned' ? ownedWhere : scope === 'shared' ? sharedWhere : { OR: [ownedWhere, sharedWhere] };
      const where: Prisma.CapsuleWhereInput = { AND: [scopeWhere, {
        status,
        // Prisma uses ILIKE for contains; escape pattern characters so search stays literal.
        title: search ? { contains: search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } : undefined,
      }] };
      const [owned, shared, invitations] = await Promise.all([
        tx.capsule.count({ where: ownedWhere }), tx.capsule.count({ where: sharedWhere }),
        tx.invitation.count({ where: actionableInvitations(userId, user?.email, new Date()) }),
      ]);
      const counts = { all: owned + shared, owned, shared, invitations };
      const total = status || search ? await tx.capsule.count({ where }) : counts[scope];
      const skip = (page - 1) * limit;
      const rows = skip >= total ? [] : await tx.capsule.findMany({
        where, orderBy: [{ [field]: direction }, { id: 'asc' }], skip, take: limit,
        include: {
          _count: activeMemberCount, unlockPolicy: openingPolicy,
          members: { where: membership, select: { id: true }, take: 1 },
          recipients: { where: recipient, select: { id: true }, take: 1 },
        },
      });
      const items = rows.flatMap(row => {
        const role = this.authz.resolveRole(row, userId, {
          isActiveMember: row.members.length > 0, isActiveRecipient: row.recipients.length > 0,
        });
        return role ? [this.summary(row, role, 1 + row._count.members)] : [];
      });
      const totalPages = Math.ceil(total / limit);
      return { items, counts, pagination: { page, limit, total, totalPages,
        hasNextPage: page < totalPages, hasPrevPage: page > 1 && totalPages > 0 } };
    }, repeatableRead);
  }

  async get(userId: string, capsuleId: string) {
    return this.db.$transaction(async tx => {
      const capsule = await tx.capsule.findUnique({ where: { id: capsuleId }, include: { _count: activeMemberCount, unlockPolicy: openingPolicy } });
      const role = await this.authz.authorizeForUser(tx, capsule, userId, 'view');
      return this.detail(capsule!, role, 1 + capsule!._count.members);
    }, repeatableRead);
  }

  async rename(userId: string, capsuleId: string, title: string) {
    const capsule = await this.guarded(() => this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      await this.authz.authorizeForUser(tx, ctx.capsule, userId, 'rename');
      const renamed = await tx.capsule.update({ where: { id: capsuleId }, data: { title }, include: { _count: activeMemberCount, unlockPolicy: openingPolicy } });
      if (ctx.capsule?.title !== renamed.title) await recordActivity(tx, {
        capsuleId: renamed.id, actorId: userId, action: 'CAPSULE_RENAMED',
        metadata: { oldTitle: ctx.capsule?.title, newTitle: renamed.title },
      });
      ctx.afterCommit(() => this.events.emit('capsule:renamed', {
        capsuleId: renamed.id, title: renamed.title, updatedAt: renamed.updatedAt, actorId: userId,
      }));
      return renamed;
    }));
    return this.detail(capsule, 'OWNER', 1 + capsule._count.members);
  }

  async deleteDraft(userId: string, capsuleId: string) {
    await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      await this.authz.authorizeForUser(tx, ctx.capsule, userId, 'delete');
      await lockPolicyGraph(tx);
      await onDraftDeleted(tx, capsuleId);
      const deleted = await tx.capsule.delete({ where: { id: capsuleId } }).catch((error: unknown) => {
        if (prismaErrorCode(error) === 'P2003')
          throw new ApiError('CAPSULE_REFERENCED_AS_DEPENDENCY', 'Remove dependencies referencing this capsule before deleting it', 409);
        throw error;
      });
      ctx.afterCommit(() => this.events.emit('capsule:deleted', { capsuleId: deleted.id, actorId: userId }));
    });
  }

  private async guarded<T>(work: () => Promise<T>) {
    try { return await work(); }
    catch (error) {
      if (isCheckViolation(error)) throw invalidTitle();
      throw error;
    }
  }

  private summary(row: Capsule & Partial<CapsuleWithOpening>, role: CapsuleRole, memberCount: number): CapsuleSummary {
    return { id: row.id, title: row.title, role, status: row.status, openingSummary: openingSummary(row.unlockPolicy),
      updatedAt: row.updatedAt, createdAt: row.createdAt, memberCount };
  }

  private detail(row: Capsule & Partial<CapsuleWithOpening>, role: CapsuleRole, memberCount = 1) {
    const { updatedAt, createdAt, ...rest } = this.summary(row, role, memberCount);
    return { ...rest, lastSealError: role === 'OWNER' && row.status === 'DRAFT' ? row.lastSealError : null, scheduledSealAt: row.scheduledSealAt, sealedAt: row.sealedAt, unlockedAt: row.unlockedAt,
      createdAt, updatedAt, capabilities: this.authz.capabilities(role, row.status) };
  }
}

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CapsuleLockContext, CapsuleLockService, LockedCapsule } from '../../common/capsule-lock.service';
import { prismaErrorCode } from '../../common/db-errors';
import { ApiError } from '../../common/errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { recordActivity } from '../activity/activity.service';
import { CapsuleAuthzService, visibleCapsuleAccess } from '../capsules/capsule-authz.service';
import { RealtimeEventsService } from '../collaboration/realtime-events.service';
import { SettingsDto } from './lifecycle.dto';
import { ActorContext, LifecycleEventsSeam } from './lifecycle-events.seam';
import { cycleDetected, dependencyIds, introducesCycle, lockPolicyGraph, policyInput, readPolicy, StoredNode, writePolicy } from './policy-store';
import { evaluatePolicyTree, futureDate, hasEarlyOpeningRisk, parsePolicy, walkPolicy } from './unlock-policy';

const readOptions = { ...transactionOptions, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };
const missingCapsule = () => new ApiError('NOT_FOUND', 'Capsule not found', 404);
const missingDependency = () => new ApiError('NOT_FOUND', 'Dependency capsule not found', 404);

export function conditionSatisfied(node: StoredNode, now: Date) {
  return evaluatePolicyTree(node, leaf => {
    switch (leaf.type) {
      case 'TIME': return leaf.unlockAt <= now;
      case 'APPROVAL': return leaf.approvedBy.length >= leaf.requiredApprovals;
      case 'DEPENDENCY': return leaf.opened;
      default: return false;
    }
  });
}

function prerequisites(hasBlock: boolean, policy: StoredNode | null, voters: number, schedule: Date | null) {
  const nodes = policy ? [...walkPolicy(policy)] : [];
  const hasPolicy = !!policy && nodes.every(node => node.type !== 'TIME' || !schedule || node.unlockAt > schedule);
  const validElectorate = nodes.every(node => node.type !== 'APPROVAL' || node.requiredApprovals <= voters);
  const reason = !hasBlock ? 'Add at least one memory block before sealing.'
    : !hasPolicy ? 'Configure a valid opening policy before sealing.'
      : !validElectorate ? 'An approval threshold exceeds the number of eligible voters.' : null;
  return { hasBlock, hasPolicy, validElectorate, readyToSeal: reason === null, reason };
}

type PublicPolicy = { type: 'GROUP_AND' | 'GROUP_OR'; children: PublicPolicy[] }
  | { type: 'TIME'; unlockAt: Date } | { type: 'APPROVAL'; requiredApprovals: number }
  | { type: 'DEPENDENCY'; dependencyCapsuleId?: string };

function presentPolicy(node: StoredNode, visible: Map<string, string>): PublicPolicy {
  if (node.type === 'DEPENDENCY') return { type: node.type,
    ...(visible.has(node.dependencyCapsuleId) ? { dependencyCapsuleId: node.dependencyCapsuleId } : {}) };
  if (node.type === 'TIME') return { type: node.type, unlockAt: node.unlockAt };
  if (node.type === 'APPROVAL') return { type: node.type, requiredApprovals: node.requiredApprovals };
  return { type: node.type, children: node.children.map(child => presentPolicy(child, visible)) };
}

type Progress = { id: string; type: StoredNode['type']; satisfied: boolean; children?: Progress[]; unlockAt?: Date;
  requiredApprovals?: number; approvals?: number; eligible?: boolean; alreadyApproved?: boolean;
  dependencyStatus?: 'UNLOCKED' | 'LOCKED'; dependencyTitle?: string };

function presentProgress(node: StoredNode, visible: Map<string, string>, userId: string, canVote: boolean, now: Date): Progress {
  const common = { id: node.id, type: node.type, satisfied: conditionSatisfied(node, now) };
  switch (node.type) {
    case 'GROUP_AND':
    case 'GROUP_OR': return { ...common, children: node.children.map(child => presentProgress(child, visible, userId, canVote, now)) };
    case 'TIME': return { ...common, unlockAt: node.unlockAt };
    case 'APPROVAL': return { ...common, approvals: node.approvedBy.length, requiredApprovals: node.requiredApprovals,
      eligible: canVote && node.electorate.includes(userId), alreadyApproved: node.approvedBy.includes(userId) };
    case 'DEPENDENCY': return { ...common, dependencyStatus: node.opened ? 'UNLOCKED' : 'LOCKED',
      dependencyTitle: visible.get(node.dependencyCapsuleId) };
  }
}

@Injectable()
export class CapsuleLifecycleService {
  constructor(private readonly db: PrismaService, private readonly locks: CapsuleLockService,
    private readonly authz: CapsuleAuthzService, private readonly events: RealtimeEventsService,
    private readonly seam: LifecycleEventsSeam) {}

  settings(capsuleId: string, userId: string) {
    return this.db.$transaction(async tx => {
      const capsule = await tx.capsule.findUnique({ where: { id: capsuleId } });
      const role = await this.authz.authorizeForUser(tx, capsule, userId, 'view');
      if (!capsule) throw missingCapsule();
      return this.presentSettings(tx, capsule, userId, role === 'OWNER' && capsule.status === 'DRAFT', new Date());
    }, readOptions);
  }

  candidates(capsuleId: string, userId: string) {
    return this.db.$transaction(async tx => {
      const capsule = await tx.capsule.findUnique({ where: { id: capsuleId } });
      await this.authz.authorizeForUser(tx, capsule, userId, 'manageSettings');
      const candidates = await tx.capsule.findMany({
        where: { id: { not: capsuleId }, ...await this.visibility(tx, userId) },
        select: { id: true, title: true, status: true }, orderBy: [{ title: 'asc' }, { id: 'asc' }],
      });
      return { candidates };
    }, readOptions);
  }

  saveSettings(capsuleId: string, userId: string, dto: SettingsDto) {
    return this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      const capsule = ctx.capsule;
      await this.authz.authorizeForUser(tx, capsule, userId, 'manageSettings');
      if (!capsule) throw missingCapsule();
      const now = new Date();
      const scheduledSealAt = dto.scheduledSealAt == null
        ? dto.scheduledSealAt === null ? null : capsule.scheduledSealAt
        : futureDate(dto.scheduledSealAt, now, 'Sealing time');
      const previous = dto.policy === undefined ? await readPolicy(tx, capsule.id) : null;
      const proposed = previous ? policyInput(previous) : dto.policy;
      const policy = proposed == null ? null : parsePolicy(proposed, now, scheduledSealAt);
      if (hasEarlyOpeningRisk(policy) && dto.confirmEarlyOpening !== true) {
        throw new ApiError('EARLY_OPENING_CONFIRMATION_REQUIRED', 'Confirm that this policy can open the capsule before the configured date.', 400);
      }
      const ids = dependencyIds(policy);
      if (ids.includes(capsule.id)) throw cycleDetected();
      if (dto.policy !== undefined) {
        // Serialize graph writers across capsules and processes before checking reachability.
        // The capsule row lock allows foreign-key KEY SHARE locks on other capsules.
        await lockPolicyGraph(tx);
        const visible = await this.visibleDependencies(tx, ids, userId);
        if (visible.size !== ids.length) throw missingDependency();
        if (await introducesCycle(tx, capsule.id, ids)) throw cycleDetected();
        try { await writePolicy(tx, capsule.id, policy); }
        catch (error) {
          if (prismaErrorCode(error) === 'P2003') throw missingDependency();
          throw error;
        }
      }
      const saved = await tx.capsule.update({ where: { id: capsule.id }, data: { scheduledSealAt, lastSealError: null } });
      await recordActivity(tx, { capsuleId: capsule.id, actorId: userId, action: 'SETTINGS_UPDATED',
        metadata: { hasScheduledSeal: Boolean(scheduledSealAt), policyConfigured: Boolean(policy) } });
      ctx.afterCommit(() => this.events.emit('capsule:settingsUpdated', { capsuleId: capsule.id, actorId: userId }));
      return this.presentSettings(tx, saved, userId, true, now);
    });
  }

  async sealCapsule(capsuleId: string, actor: ActorContext, clock?: Date) {
    const outcome = await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      const capsule = ctx.capsule;
      const now = clock ?? new Date();
      if (actor.type === 'USER') {
        const role = await this.authz.authorizeForUser(tx, capsule, actor.userId, 'view');
        if (role !== 'OWNER') throw new ApiError('FORBIDDEN', 'Only the owner can seal this capsule.', 403);
      }
      if (!capsule) {
        if (actor.type === 'SYSTEM') return { transitioned: false, outcome: 'NOT_DUE' } as const;
        throw missingCapsule();
      }
      if (capsule.status !== 'DRAFT') {
        if (actor.type === 'SYSTEM') return { transitioned: false, outcome: 'ALREADY_SEALED' } as const;
        throw new ApiError('CAPSULE_ALREADY_SEALED', 'This capsule has already been sealed.', 409);
      }
      if (actor.type === 'SYSTEM' && (!capsule.scheduledSealAt || capsule.scheduledSealAt > now || capsule.lastSealError))
        return { transitioned: false, outcome: 'NOT_DUE' } as const;

      const { policy, electorate, hasBlock } = await this.sealFacts(tx, capsule);
      const check = prerequisites(hasBlock, policy, electorate.length, capsule.scheduledSealAt);
      const reason = check.reason ?? (await introducesCycle(tx, capsule.id, dependencyIds(policy)) ? 'Remove the cycle in the opening dependencies before sealing.' : null);

      if (reason) {
        if (actor.type === 'USER') throw new ApiError('SEAL_PREREQUISITES_UNMET', reason, 400);
        await tx.capsule.update({ where: { id: capsule.id }, data: { lastSealError: reason } });
        ctx.afterCommit(() => this.events.emit('capsule:settingsUpdated', { capsuleId: capsule.id, actorId: null }));
        return { transitioned: false, outcome: 'PREREQUISITES_UNMET' } as const;
      }

      const approvals = [...walkPolicy(policy!)].filter(node => node.type === 'APPROVAL').map(node => node.id);
      if (approvals.length) await tx.unlockCondition.updateMany({
        where: { id: { in: approvals } }, data: { electorateRule: 'SEAL_TIME_EDITORS', electorateSnapshot: electorate },
      });

      await tx.capsule.update({ where: { id: capsule.id }, data: { status: 'SEALED', sealedAt: now, lastSealError: null } });
      
      await recordActivity(tx, { capsuleId: capsule.id, actorId: actor.type === 'USER' ? actor.userId : null,
        action: 'CAPSULE_SEALED', metadata: { statusFrom: 'DRAFT', statusTo: 'SEALED' } });
        
      await this.seam.onSealed(tx, { capsuleId: capsule.id, actor, sealedAt: now });
      ctx.afterCommit(() => this.events.emit('capsule:sealed', {
        capsuleId: capsule.id, actorId: actor.type === 'USER' ? actor.userId : null, sealedAt: now,
      }));
      return { transitioned: true, outcome: 'SEALED', sealedAt: now } as const;
    });
    if (!outcome.transitioned) return outcome;
    const { unlocked } = await this.evaluateAndUnlock(capsuleId, clock ?? outcome.sealedAt);
    return { ...outcome, status: unlocked ? 'UNLOCKED' as const : 'SEALED' as const };
  }

  async approveCondition(capsuleId: string, conditionId: string, userId: string, clock?: Date) {
    const result = await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      const capsule = ctx.capsule;
      const now = clock ?? new Date();
      await this.authz.authorizeForUser(tx, capsule, userId, 'view');
      if (!capsule || capsule.status !== 'SEALED')
        throw new ApiError('CAPSULE_NOT_SEALED', 'Approvals are only accepted while the capsule is sealed.', 409);
      const policy = await readPolicy(tx, capsule.id);
      const node = policy && [...walkPolicy(policy)].find(part => part.id === conditionId.toLowerCase());
      if (!policy || node?.type !== 'APPROVAL') throw new ApiError('NOT_FOUND', 'Approval condition not found', 404);
      if (!node.electorate.includes(userId)) throw new ApiError('FORBIDDEN', 'You are not eligible to vote on this condition.', 403);

      const inserted = await tx.approval.createMany({
        data: { conditionId: node.id, userId, approvedAt: now }, skipDuplicates: true,
      });
      const approval = await tx.approval.findUniqueOrThrow({ where: { conditionId_userId: { conditionId: node.id, userId } } });
      if (!inserted.count) return { approval, alreadyApproved: true, unlocked: false, now };
      node.approvedBy.push(userId);
      await recordActivity(tx, { capsuleId: capsule.id, actorId: userId, action: 'APPROVAL_RECORDED', metadata: { conditionId: node.id } });
      ctx.afterCommit(() => this.events.emit('approval:recorded', { capsuleId: capsule.id, actorId: userId, conditionId: node.id }));
      const unlocked = conditionSatisfied(policy, now);
      if (unlocked) await this.unlock(tx, ctx, capsule.id, now);
      return { approval, alreadyApproved: false, unlocked, now };
    });
    if (result.unlocked) await this.evaluateDependents(capsuleId, result.now);
    return { approval: result.approval, alreadyApproved: result.alreadyApproved, unlocked: result.unlocked };
  }

  async evaluateAndUnlock(capsuleId: string, now = new Date()) {
    const unlocked = await this.evaluateOne(capsuleId, now);
    if (unlocked) await this.evaluateDependents(capsuleId, now);
    return { unlocked };
  }

  private evaluateOne(capsuleId: string, now: Date) {
    return this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      if (ctx.capsule?.status !== 'SEALED') return false;
      const policy = await readPolicy(tx, ctx.capsule.id);
      if (!policy || !conditionSatisfied(policy, now)) return false;
      await this.unlock(tx, ctx, ctx.capsule.id, now);
      return true;
    });
  }

  private async unlock(tx: Prisma.TransactionClient, ctx: CapsuleLockContext, capsuleId: string, now: Date) {
    await tx.capsule.update({ where: { id: capsuleId }, data: { status: 'UNLOCKED', unlockedAt: now } });
    await recordActivity(tx, { capsuleId, actorId: null, action: 'CAPSULE_UNLOCKED',
      metadata: { statusFrom: 'SEALED', statusTo: 'UNLOCKED' } });
    await this.seam.onUnlocked(tx, { capsuleId, unlockedAt: now });
    ctx.afterCommit(() => this.events.emit('capsule:unlocked', { capsuleId, actorId: null, unlockedAt: now }));
  }

  private async evaluateDependents(opened: string, now: Date) {
    const pending = new Set<string>();
    do {
      const dependents = await this.db.capsule.findMany({
        where: { status: 'SEALED', unlockPolicy: { conditions: { some: { nodeType: 'DEPENDENCY', dependencyCapsuleId: opened } } } },
        select: { id: true }, orderBy: { id: 'asc' },
      });
      for (const row of dependents) pending.add(row.id);
      opened = '';
      for (const next of [...pending].sort()) {
        pending.delete(next);
        // Keep unsatisfied nodes eligible for reevaluation if another branch opens later.
        if (await this.evaluateOne(next, now)) { opened = next; break; }
      }
    } while (opened);
  }

  private async sealFacts(tx: Prisma.TransactionClient, capsule: LockedCapsule) {
    const [policy, count, members] = await Promise.all([
      readPolicy(tx, capsule.id),
      tx.memoryBlock.count({ where: { capsuleId: capsule.id } }),
      tx.capsuleMember.findMany({ where: { capsuleId: capsule.id, status: 'ACTIVE' }, select: { userId: true } }),
    ]);
    return { policy, hasBlock: count > 0, electorate: [...new Set([capsule.ownerId, ...members.map(member => member.userId)])].sort() };
  }

  private async presentSettings(tx: Prisma.TransactionClient, capsule: LockedCapsule, userId: string, canConfigure: boolean, now: Date) {
    const facts = canConfigure ? await this.sealFacts(tx, capsule)
      : { policy: await readPolicy(tx, capsule.id), hasBlock: false, electorate: [] };
    const { policy } = facts;
    const visible = await this.visibleDependencies(tx, dependencyIds(policy), userId);
    return {
      scheduledSealAt: capsule.scheduledSealAt, lastSealError: canConfigure ? capsule.lastSealError : null,
      policy: policy ? presentPolicy(policy, visible) : null,
      progress: policy ? presentProgress(policy, visible, userId, capsule.status === 'SEALED', now) : null,
      hasEarlyOpeningRisk: hasEarlyOpeningRisk(policy), canConfigure,
      prerequisites: canConfigure ? prerequisites(facts.hasBlock, policy, facts.electorate.length, capsule.scheduledSealAt) : null,
    };
  }

  private async visibility(tx: Prisma.TransactionClient, userId: string) {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
    return visibleCapsuleAccess(userId, user?.email);
  }

  private async visibleDependencies(tx: Prisma.TransactionClient, ids: string[], userId: string) {
    if (!ids.length) return new Map<string, string>();
    const rows = await tx.capsule.findMany({
      where: { id: { in: ids }, ...await this.visibility(tx, userId) }, select: { id: true, title: true },
    });
    return new Map(rows.map(row => [row.id, row.title]));
  }
}

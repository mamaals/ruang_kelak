import { Inject, Injectable } from '@nestjs/common';
import { ActivityAction, Invitation, Prisma } from '@prisma/client';
import { createHmac, randomBytes } from 'node:crypto';
import { CapsuleLockContext, CapsuleLockService } from '../../common/capsule-lock.service';
import { CONFIG, Config } from '../../common/config/env';
import { prismaErrorCode } from '../../common/db-errors';
import { lockSharingEmail } from '../../common/email';
import { ApiError } from '../../common/errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { recordActivity } from '../activity/activity.service';
import { RealtimeEventsService } from '../collaboration/realtime-events.service';
import { CapsuleAuthzService, CapsuleAction, CapsuleRole } from '../capsules/capsule-authz.service';
import { InvitationNotificationSeam } from './invitation-notification.seam';
import { MembershipEventsService } from './membership-events.service';
import { actionableInvitations } from './sharing.queries';

const invitationFields = {
  id: true, inviteeEmail: true, role: true, status: true, expiresAt: true, createdAt: true,
} satisfies Prisma.InvitationSelect;
const invitationView = (row: Pick<Invitation, keyof typeof invitationFields>) => ({
  id: row.id, email: row.inviteeEmail, role: row.role, status: row.status, expiresAt: row.expiresAt, createdAt: row.createdAt,
});

const recipientDetails = { user: { select: { name: true } } } satisfies Prisma.CapsuleRecipientInclude;
function recipientView(row: Prisma.CapsuleRecipientGetPayload<{ include: typeof recipientDetails }>) {
  return { id: row.id, email: row.recipientEmail, name: row.user?.name ?? null,
    userId: row.userId, status: row.status, createdAt: row.createdAt };
}

const missing = () => new ApiError('NOT_FOUND', 'Resource not found', 404);
const notPending = () => new ApiError('INVITATION_NOT_PENDING', 'Invitation is no longer pending', 409);
const alreadyPending = () => new ApiError('INVITATION_ALREADY_PENDING', 'This email already has a pending invitation', 409);
const alreadyMember = () => new ApiError('ALREADY_MEMBER', 'This person is already a member', 409);
const expired = () => new ApiError('INVITATION_EXPIRED', 'Invitation has expired', 409);
const dayMs = 86400000;

@Injectable()
export class SharingService {
  constructor(private readonly db: PrismaService, private readonly locks: CapsuleLockService,
    private readonly authz: CapsuleAuthzService, private readonly events: MembershipEventsService,
    private readonly notifications: InvitationNotificationSeam, private readonly realtime: RealtimeEventsService,
    @Inject(CONFIG) private readonly config: Config) {}

  async listSent(capsuleId: string, userId: string) {
    return this.locks.withCapsule(capsuleId, async (tx, { capsule }) => {
      await this.authz.authorizeForUser(tx, capsule, userId, 'viewSharing');
      const now = new Date();
      const pending = { capsuleId, status: 'PENDING' } as const;
      await tx.invitation.updateMany({ where: { ...pending, expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });
      const rows = await tx.invitation.findMany({
        where: pending, select: invitationFields, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
      return { invitations: rows.map(invitationView) };
    });
  }

  async invite(capsuleId: string, userId: string, email: string) {
    try {
      return await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
        const { capsule } = ctx;
        await this.authz.authorizeForUser(tx, capsule, userId, 'manageSharing');
        await lockSharingEmail(tx, email);
        const invitee = await tx.user.findUnique({ where: { email }, select: { id: true } });
        if (invitee?.id === userId) throw new ApiError('VALIDATION_ERROR', 'You already own this capsule', 400);
        if (invitee && await tx.capsuleMember.findUnique({
          where: { capsuleId_userId: { capsuleId, userId: invitee.id }, status: 'ACTIVE' }, select: { id: true },
        })) throw alreadyMember();

        const now = new Date();
        const pending = { capsuleId, inviteeEmail: email, role: 'COLLABORATOR', status: 'PENDING' } as const;
        const previous = await tx.invitation.findFirst({ where: pending, select: { id: true, expiresAt: true } });
        if (previous && previous.expiresAt > now) throw alreadyPending();

        const recent = { capsuleId, createdAt: { gte: new Date(now.getTime() - dayMs) } };
        if (await tx.invitation.count({ where: recent }) >= this.config.inviteDailyCapsuleLimit) {
          const earliest = await tx.invitation.findFirstOrThrow({
            where: recent, orderBy: { createdAt: 'asc' }, select: { createdAt: true },
          });
          const retryAfter = Math.max(1, Math.ceil((earliest.createdAt.getTime() + dayMs - now.getTime()) / 1000));
          throw new ApiError('RATE_LIMIT_EXCEEDED', 'Daily capsule invitation limit reached', 429, undefined, retryAfter);
        }
        if (previous) await tx.invitation.update({ where: { id: previous.id }, data: { status: 'EXPIRED' } });

        const tokenHash = createHmac('sha256', this.config.pepper)
          .update('invitation:' + randomBytes(32).toString('base64url')).digest('hex');
        const row = await tx.invitation.create({
          data: { capsuleId, inviterId: userId, inviteeEmail: email, inviteeUserId: invitee?.id,
            tokenHash, expiresAt: new Date(now.getTime() + this.config.invitationMs) }, select: invitationFields,
        });
        await this.notifications.queue(tx, { id: row.id, capsuleId });
        await this.record(tx, ctx, row.role, 'INVITATION_SENT', userId);
        return { invitation: invitationView(row), notificationQueued: true };
      });
    } catch (error) {
      if (prismaErrorCode(error) === 'P2002' && error instanceof Prisma.PrismaClientKnownRequestError &&
          /invitee_email|invitations_pending_capsule_email_role_uq/.test(String(error.meta?.target))) throw alreadyPending();
      throw error;
    }
  }

  async revoke(capsuleId: string, userId: string, id: string) {
    const outcome = await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      const { capsule } = ctx;
      await this.authz.authorizeForUser(tx, capsule, userId, 'manageSharing');
      const row = await tx.invitation.findUnique({ where: { id, capsuleId }, select: { status: true, expiresAt: true } });
      if (!row) throw missing();
      if (row.status !== 'PENDING') throw notPending();
      const now = new Date();
      const isExpired = row.expiresAt <= now;
      await tx.invitation.update({ where: { id }, data: { status: isExpired ? 'EXPIRED' : 'REVOKED', respondedAt: isExpired ? undefined : now } });
      if (!isExpired) await this.record(tx, ctx, 'COLLABORATOR', 'INVITATION_REVOKED', userId);
      return isExpired;
    });
    if (outcome) throw expired();
  }

  async inbox(userId: string) {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { email: true } });
    const invitations = await this.db.invitation.findMany({
      where: actionableInvitations(userId, user?.email, new Date()),
      select: { id: true, capsuleId: true, capsule: { select: { title: true, status: true } },
        inviter: { select: { id: true, name: true } }, role: true, status: true, expiresAt: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return { invitations: invitations.map(({ capsule, ...row }) => ({
      ...row, capsuleTitle: capsule.title, capsuleStatus: capsule.status,
    })) };
  }

  async respond(id: string, userId: string, accept: boolean) {
    const target = await this.db.invitation.findUnique({ where: { id }, select: { capsuleId: true } });
    if (!target) throw missing();
    const { capsuleId } = target;
    const outcome = await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      const { capsule } = ctx;
      const row = await tx.invitation.findUnique({
        where: { id, capsuleId, role: 'COLLABORATOR' },
        select: { inviteeUserId: true, inviteeEmail: true, expiresAt: true, status: true },
      });
      const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (!capsule || !row || !user || (row.inviteeUserId !== userId && row.inviteeEmail !== user.email)) throw missing();
      if (capsule.status !== 'DRAFT')
        throw new ApiError('CAPSULE_NOT_DRAFT', 'Draft collaborator invitations cannot be answered after sealing', 409);
      if (row.status !== 'PENDING') throw notPending();
      const now = new Date();
      if (row.expiresAt <= now) {
        await tx.invitation.update({ where: { id }, data: { status: 'EXPIRED' } });
        return { error: expired() };
      }
      if (accept && capsule.ownerId === userId) throw alreadyMember();
      const membership = accept ? await tx.capsuleMember.upsert({
        where: { capsuleId_userId: { capsuleId, userId } },
        create: { capsuleId, userId, joinedAt: now },
        update: { status: 'ACTIVE', joinedAt: now, leftAt: null },
        select: { id: true, capsuleId: true, userId: true, status: true, joinedAt: true },
      }) : undefined;
      const invitation = await tx.invitation.update({
        where: { id }, data: { status: accept ? 'ACCEPTED' : 'DECLINED', inviteeUserId: userId, respondedAt: now },
        select: { ...invitationFields, capsuleId: true },
      });
      await this.record(tx, ctx, 'COLLABORATOR', accept ? 'INVITATION_ACCEPTED' : 'INVITATION_DECLINED', userId);
      return { response: { invitation: { ...invitationView(invitation), capsuleId }, ...(membership ? { membership } : {}) } };
    });
    if (outcome.error) throw outcome.error;
    return outcome.response;
  }

  async listMembers(capsuleId: string, userId: string) {
    return this.read(capsuleId, userId, 'viewMembers', async (tx, role) => {
      const { owner, members } = await tx.capsule.findUniqueOrThrow({
        where: { id: capsuleId },
        select: { owner: { select: { id: true, name: true } }, members: {
          where: { status: 'ACTIVE' }, orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
          select: { id: true, userId: true, status: true, joinedAt: true,
            user: { select: { name: true, email: role === 'OWNER' } } },
        } },
      });
      return { owner: { ...owner, role: 'OWNER' as const }, members: members.map(({ user, ...member }) => ({
        ...member, name: user.name, ...(role === 'OWNER' ? { email: user.email } : {}), role: 'COLLABORATOR' as const,
      })) };
    });
  }

  async endMembership(capsuleId: string, userId: string, memberId?: string) {
    const reason = memberId ? 'REMOVED' : 'LEFT';
    await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      const { capsule, afterCommit } = ctx;
      if (!memberId && capsule?.ownerId === userId)
        throw new ApiError('OWNER_CANNOT_LEAVE', 'The owner cannot leave this capsule', 400);
      await this.authz.authorizeForUser(tx, capsule, userId, memberId ? 'manageSharing' : 'editStory');
      const member = await tx.capsuleMember.findUnique({
        where: memberId ? { id: memberId, capsuleId, status: 'ACTIVE' }
          : { capsuleId_userId: { capsuleId, userId }, status: 'ACTIVE' },
        select: { id: true, userId: true },
      });
      if (!member) throw missing();
      await tx.capsuleMember.update({ where: { id: member.id }, data: { status: reason, leftAt: new Date() } });
      afterCommit(() => this.events.emitRevoked({ capsuleId, userId: member.userId, reason }));
      await this.record(tx, ctx, 'COLLABORATOR', memberId ? 'MEMBER_REMOVED' : 'MEMBER_LEFT', userId, member.userId);
    });
  }

  async listRecipients(capsuleId: string, userId: string) {
    return this.read(capsuleId, userId, 'viewSharing', async tx => {
      const rows = await tx.capsuleRecipient.findMany({
        where: { capsuleId, status: 'ACTIVE' }, include: recipientDetails,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return { recipients: rows.map(recipientView) };
    });
  }

  async grant(capsuleId: string, userId: string, email: string) {
    return this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      await this.authz.authorizeForUser(tx, ctx.capsule, userId, 'manageSharing');
      await lockSharingEmail(tx, email);
      const user = await tx.user.findUnique({ where: { email }, select: { id: true } });
      const key = { capsuleId_recipientEmail: { capsuleId, recipientEmail: email } };
      const previous = await tx.capsuleRecipient.findUnique({ where: key, select: { status: true } });
      if (previous?.status === 'ACTIVE') throw new ApiError('DUPLICATE_GRANT', 'This email is already designated', 409);
      const grant = { userId: user?.id ?? null, grantedById: userId, status: 'ACTIVE' as const };
      const row = await tx.capsuleRecipient.upsert({
        where: key, include: recipientDetails,
        create: { capsuleId, recipientEmail: email, ...grant }, update: { ...grant, revokedAt: null },
      });
      await this.record(tx, ctx, 'RECIPIENT', 'RECIPIENT_GRANTED', userId, row.userId);
      return { recipient: recipientView(row) };
    });
  }

  async revokeGrant(capsuleId: string, userId: string, id: string) {
    await this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      await this.authz.authorizeForUser(tx, ctx.capsule, userId, 'manageSharing');
      const [row] = await tx.capsuleRecipient.updateManyAndReturn({
        where: { id, capsuleId, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: new Date() }, select: { userId: true },
      });
      if (!row) throw missing();
      await this.record(tx, ctx, 'RECIPIENT', 'RECIPIENT_REVOKED', userId, row.userId);
    });
  }

  private async record(tx: Prisma.TransactionClient, ctx: CapsuleLockContext, role: 'COLLABORATOR' | 'RECIPIENT',
    action: ActivityAction, actorId: string, targetUserId?: string | null) {
    const capsuleId = ctx.capsule!.id;
    await recordActivity(tx, { capsuleId, actorId, action, metadata: { role, targetUserId } });
    ctx.afterCommit(() => this.realtime.emit('activity:recorded', { capsuleId, actorId }));
  }

  private read<T>(capsuleId: string, userId: string, action: CapsuleAction,
    work: (tx: Prisma.TransactionClient, role: CapsuleRole) => Promise<T>) {
    return this.db.$transaction(async tx => {
      const capsule = await tx.capsule.findUnique({ where: { id: capsuleId } });
      const role = await this.authz.authorizeForUser(tx, capsule, userId, action);
      return work(tx, role);
    }, { ...transactionOptions, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}

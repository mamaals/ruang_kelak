import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { CONFIG, Config } from '../../common/config/env';
import { normalizeEmail } from '../../common/email';

type Audience = { id: string | null; email: string };

export function distinctAudience(entries: Audience[]) {
  const byEmail = new Map<string, Audience>();
  for (const entry of entries) {
    const email = normalizeEmail(entry.email);
    const existing = byEmail.get(email);
    if (!existing || (!existing.id && entry.id)) byEmail.set(email, { id: entry.id, email });
  }
  return [...byEmail.values()];
}

@Injectable()
export class NotificationsService {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async invitation(tx: Prisma.TransactionClient, invitationId: string) {
    const item = await tx.invitation.findUniqueOrThrow({
      where: { id: invitationId }, select: { capsuleId: true, inviteeEmail: true, inviteeUserId: true, role: true,
        capsule: { select: { title: true } }, inviter: { select: { name: true } } },
    });
    await this.enqueue(tx, [{
      capsuleId: item.capsuleId, recipientEmail: normalizeEmail(item.inviteeEmail), recipientUserId: item.inviteeUserId,
      eventType: 'INVITATION_SENT', idempotencyKey: 'invitation:' + invitationId + ':sent',
      payload: { capsuleId: item.capsuleId, capsuleTitle: item.capsule.title,
        inviterName: item.inviter.name, role: item.role, workspacePath: '/workspace' },
    }]);
  }

  async lifecycle(tx: Prisma.TransactionClient, capsuleId: string, eventType: 'CAPSULE_SEALED' | 'CAPSULE_UNLOCKED', at: Date) {
    const item = await tx.capsule.findUniqueOrThrow({ where: { id: capsuleId }, select: {
      title: true, owner: { select: { id: true, email: true } },
      members: { where: { status: 'ACTIVE' }, select: { user: { select: { id: true, email: true } } } },
      recipients: { where: { status: 'ACTIVE' }, select: { userId: true, recipientEmail: true } },
    } });
    const recipients = distinctAudience([item.owner, ...item.members.map(entry => entry.user),
      ...item.recipients.map(entry => ({ id: entry.userId, email: entry.recipientEmail }))]);
    const transition = eventType === 'CAPSULE_SEALED' ? 'sealed' : 'unlocked';
    const payload = { capsuleId, capsuleTitle: item.title, capsulePath: '/capsules/' + capsuleId,
      [eventType === 'CAPSULE_SEALED' ? 'sealedAt' : 'unlockedAt']: at.toISOString() };
    await this.enqueue(tx, recipients.map(({ id, email }) => ({
      capsuleId, recipientEmail: email, recipientUserId: id, eventType, payload,
      // The digest keeps long addresses within the key limit and out of identifiers.
      idempotencyKey: 'capsule:' + capsuleId + ':' + transition + ':' + createHash('sha256').update(email).digest('hex'),
    })));
  }

  private enqueue(tx: Prisma.TransactionClient, rows: Prisma.NotificationCreateManyInput[]) {
    return tx.notification.createMany({
      data: rows.map(row => ({ ...row, maxAttempts: this.config.notificationMaxAttempts })), skipDuplicates: true,
    });
  }
}

import { Injectable } from '@nestjs/common';
import { ActivityAction, Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';

type MetadataKey = 'blockId' | 'blockType' | 'oldPosition' | 'newPosition' | 'oldTitle' | 'newTitle' | 'targetUserId' |
  'conditionId' | 'statusFrom' | 'statusTo' | 'hasScheduledSeal' | 'policyConfigured' | 'role';

const ALLOWED_METADATA_KEYS = {
  CAPSULE_CREATED: [],
  CAPSULE_RENAMED: ['oldTitle', 'newTitle'],
  BLOCK_CREATED: ['blockId', 'blockType', 'newPosition'],
  BLOCK_UPDATED: ['blockId', 'blockType'],
  BLOCK_REORDERED: ['blockId', 'oldPosition', 'newPosition'],
  BLOCK_DELETED: ['blockId', 'blockType', 'oldPosition'],
  INVITATION_SENT: ['role'],
  INVITATION_REVOKED: ['role'],
  INVITATION_ACCEPTED: ['role'],
  INVITATION_DECLINED: ['role'],
  MEMBER_REMOVED: ['targetUserId'],
  MEMBER_LEFT: ['targetUserId'],
  RECIPIENT_GRANTED: ['role', 'targetUserId'],
  RECIPIENT_REVOKED: ['role', 'targetUserId'],
  SETTINGS_UPDATED: ['hasScheduledSeal', 'policyConfigured'],
  CAPSULE_SEALED: ['statusFrom', 'statusTo'],
  APPROVAL_RECORDED: ['conditionId'],
  CAPSULE_UNLOCKED: ['statusFrom', 'statusTo'],
} as const satisfies Record<ActivityAction, readonly MetadataKey[]>;

const roles = new Set(['OWNER', 'COLLABORATOR', 'RECIPIENT']);
const blocks = new Set(['TEXT', 'IMAGE', 'AUDIO', 'VIDEO']);
const statuses = new Set(['DRAFT', 'SEALED', 'UNLOCKED']);

function redactLabel(value: string) {
  return value
    .replace(/[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+/gu, '[redacted]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b|[\w-]{43,}/gu, '[redacted]')
    .replace(/\b(?:password|token|secret|authorization)\s*[:=]\s*\S+/giu, '[redacted]')
    .slice(0, 120);
}

function safeValue(key: MetadataKey, value: unknown): string | number | boolean | undefined {
  switch (key) {
    case 'oldTitle':
    case 'newTitle': return typeof value === 'string' ? redactLabel(value) : undefined;
    case 'blockId':
    case 'conditionId':
    case 'targetUserId': return typeof value === 'string' && isUUID(value) ? value : undefined;
    case 'oldPosition':
    case 'newPosition': return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    case 'hasScheduledSeal':
    case 'policyConfigured': return typeof value === 'boolean' ? value : undefined;
    case 'role': return typeof value === 'string' && roles.has(value) ? value : undefined;
    case 'blockType': return typeof value === 'string' && blocks.has(value) ? value : undefined;
    case 'statusFrom':
    case 'statusTo': return typeof value === 'string' && statuses.has(value) ? value : undefined;
  }
}

export function activityMetadata(action: ActivityAction, input: unknown) {
  const record = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const metadata: Record<string, string | boolean | number> = {};
  for (const key of ALLOWED_METADATA_KEYS[action]) {
    const value = Object.hasOwn(record, key) ? safeValue(key, record[key]) : undefined;
    if (value !== undefined) metadata[key] = value;
  }
  return metadata;
}

export function recordActivity(tx: Prisma.TransactionClient, entry: {
  capsuleId: string; actorId: string | null; action: ActivityAction; metadata?: Record<string, unknown>;
}) {
  return tx.activityLog.create({
    data: { capsuleId: entry.capsuleId, actorType: entry.actorId === null ? 'SYSTEM' : 'USER', actorUserId: entry.actorId,
      action: entry.action, metadata: activityMetadata(entry.action, entry.metadata) },
    select: { id: true },
  });
}

@Injectable()
export class ActivityService {
  constructor(private readonly db: PrismaService, private readonly authz: CapsuleAuthzService) {}

  list(capsuleId: string, userId: string, page: number, limit: number) {
    return this.db.$transaction(async tx => {
      const capsule = await tx.capsule.findUnique({ where: { id: capsuleId }, select: { id: true, ownerId: true, status: true } });
      await this.authz.authorizeForUser(tx, capsule, userId, 'viewActivity');
      const where = { capsuleId };
      const total = await tx.activityLog.count({ where });
      const skip = (page - 1) * limit;
      const rows = skip >= total ? [] : await tx.activityLog.findMany({
        where, skip, take: limit, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, action: true, actorType: true, actor: { select: { id: true, name: true } }, metadata: true, createdAt: true },
      });
      const items = rows.map(row => ({ ...row, metadata: activityMetadata(row.action, row.metadata),
        actor: row.actor ? { id: row.actor.id, name: redactLabel(row.actor.name) } : null }));
      const totalPages = Math.ceil(total / limit);
      return { items, pagination: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 && totalPages > 0 } };
    }, { ...transactionOptions, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}

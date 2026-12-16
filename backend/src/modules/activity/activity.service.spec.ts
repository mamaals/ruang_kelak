import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { activityMetadata, recordActivity } from './activity.service';

it('allows only action-specific fields with safe scalar values', () => {
  const blockId = randomUUID();
  expect(activityMetadata('BLOCK_CREATED', {
    blockId, blockType: 'TEXT', newPosition: 0, targetUserId: randomUUID(), invalid: { textContent: 'private' },
    originalFilename: 'private.jpg', storageKey: 'private/file.jpg', caption: 'private', email: 'private@example.test',
  })).toEqual({ blockId, blockType: 'TEXT', newPosition: 0 });
  expect(activityMetadata('BLOCK_REORDERED', { blockId: { secret: 'value' }, oldPosition: -1, newPosition: '3' })).toEqual({});
  expect(activityMetadata('SETTINGS_UPDATED', { hasScheduledSeal: false, policyConfigured: true, scheduledSealAt: 'value' }))
    .toEqual({ hasScheduledSeal: false, policyConfigured: true });
});

it('filters sensitive values even when placed in a display label', () => {
  const email = 'private@example.test';
  const opaque = 'a'.repeat(43);
  const jwt = 'eyJabc.eyJdef.sig';
  const data = activityMetadata('CAPSULE_RENAMED', {
    oldTitle: 'From ' + email, newTitle: 'Next ' + opaque + ' ' + jwt + ' password=private',
  });
  expect(data).toEqual({ oldTitle: 'From [redacted]', newTitle: 'Next [redacted] [redacted] [redacted]' });
});

it('records system and user actors consistently using the caller transaction', async () => {
  const create = jest.fn();
  const tx = { activityLog: { create } } as unknown as Prisma.TransactionClient;
  await recordActivity(tx, { capsuleId: 'c1', actorId: null, action: 'CAPSULE_UNLOCKED',
    metadata: { statusFrom: 'SEALED', statusTo: 'UNLOCKED', textContent: 'private' } });
  await recordActivity(tx, { capsuleId: 'c1', actorId: 'u1', action: 'CAPSULE_CREATED' });
  expect(create.mock.calls.map(([arg]) => arg.data)).toEqual([
    { capsuleId: 'c1', actorType: 'SYSTEM', actorUserId: null, action: 'CAPSULE_UNLOCKED', metadata: { statusFrom: 'SEALED', statusTo: 'UNLOCKED' } },
    { capsuleId: 'c1', actorType: 'USER', actorUserId: 'u1', action: 'CAPSULE_CREATED', metadata: {} },
  ]);
});

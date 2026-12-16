import { Prisma } from '@prisma/client';
import { CapsuleLockContext, CapsuleLockService } from '../../common/capsule-lock.service';
import { PrismaService } from '../../common/prisma.service';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { RealtimeEventsService } from '../collaboration/realtime-events.service';
import { YjsDocumentService } from '../collaboration/yjs-document.service';
import { BlocksService } from './blocks.service';

const capsuleId = '63380000-0000-4000-8000-000000000001';
const userId = '63380000-0000-4000-8000-000000000002';
const assetId = '63380000-0000-4000-8000-000000000003';
const ids = ['63380000-0000-4000-8000-000000000010', '63380000-0000-4000-8000-000000000011',
  '63380000-0000-4000-8000-000000000012'];

function fixture() {
  const rows = ids.map((id, position) => ({ id, capsuleId, position, type: position === 1 ? 'IMAGE' : 'TEXT',
    mediaAssetId: position === 1 ? assetId : null, mediaAsset: null }));
  const tx = {
    memoryBlock: {
      findMany: jest.fn().mockResolvedValue(rows),
      update: jest.fn(({ where, data }) => ({ ...rows.find(row => row.id === where.id), ...data })),
      delete: jest.fn(),
    },
    mediaAsset: { update: jest.fn() },
    activityLog: { create: jest.fn() },
  };
  const callbacks: (() => void | Promise<void>)[] = [];
  const afterCommit = jest.fn((callback: () => void | Promise<void>) => { callbacks.push(callback); });
  const emit = jest.fn();
  const withCapsule = jest.fn((_id: string, callback: (client: Prisma.TransactionClient, context: CapsuleLockContext) => unknown) =>
    callback(tx as unknown as Prisma.TransactionClient, { capsule: null, afterCommit }));
  const locks = { withCapsule } as unknown as CapsuleLockService;
  const authz = { authorizeForUser: jest.fn() } as unknown as CapsuleAuthzService;
  const service = new BlocksService({} as PrismaService, locks, authz, {} as YjsDocumentService,
    { emit } as unknown as RealtimeEventsService);
  const commit = async () => { for (const callback of callbacks) await callback(); };
  return { service, tx, afterCommit, emit, commit };
}

const positions = (blocks: { id: string; position: number }[]) => blocks.map(({ id, position }) => [id, position]);

describe('BlocksService reorder', () => {
  it.each([[0, 2, [1, 2, 0]], [2, 0, [2, 0, 1]]] as const)(
    'moves position %i to %i and emits after commit', async (from, targetPosition, order) => {
      const { service, tx, afterCommit, emit, commit } = fixture();
      const result = await service.reorder(capsuleId, userId, { blockId: ids[from], targetPosition });
      expect(positions(result.blocks)).toEqual(order.map((index, position) => [ids[index], position]));
      expect(tx.memoryBlock.update.mock.calls.map(([{ where, data }]) => [where.id, data.position]))
        .toEqual(positions(result.blocks));
      expect(tx.activityLog.create).toHaveBeenCalledTimes(1);
      expect(tx.activityLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
        capsuleId, actorUserId: userId, action: 'BLOCK_REORDERED',
        metadata: { blockId: ids[from], oldPosition: from, newPosition: targetPosition },
      }) }));
      expect(afterCommit).toHaveBeenCalledTimes(1);
      expect(emit).not.toHaveBeenCalled();
      await commit();
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit).toHaveBeenCalledWith('blocks:reordered', { capsuleId, actorId: userId, ...result });
    },
  );

  it('leaves rows, activity, and events alone for the current position', async () => {
    const { service, tx, afterCommit } = fixture();
    const result = await service.reorder(capsuleId, userId, { blockId: ids[1], targetPosition: 1 });
    expect(positions(result.blocks)).toEqual(ids.map((id, position) => [id, position]));
    expect(tx.memoryBlock.update).not.toHaveBeenCalled();
    expect(tx.activityLog.create).not.toHaveBeenCalled();
    expect(afterCommit).not.toHaveBeenCalled();
  });

  it.each([-1, 3])('rejects target position %i', async targetPosition => {
    const { service, tx, afterCommit } = fixture();
    await expect(service.reorder(capsuleId, userId, { blockId: ids[0], targetPosition }))
      .rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(tx.memoryBlock.update).not.toHaveBeenCalled();
    expect(afterCommit).not.toHaveBeenCalled();
  });

  it('rejects a missing block', async () => {
    const { service, tx, afterCommit } = fixture();
    await expect(service.reorder(capsuleId, userId, { blockId: assetId, targetPosition: 1 }))
      .rejects.toMatchObject({ status: 404, code: 'BLOCK_NOT_FOUND' });
    expect(tx.memoryBlock.update).not.toHaveBeenCalled();
    expect(afterCommit).not.toHaveBeenCalled();
  });
});

it('removes a block, orphans its asset, and emits the contiguous order after commit', async () => {
  const { service, tx, afterCommit, emit, commit } = fixture();
  const result = await service.remove(capsuleId, userId, ids[1]);
  expect(result.deletedBlockId).toBe(ids[1]);
  expect(positions(result.blocks)).toEqual([[ids[0], 0], [ids[2], 1]]);
  expect(tx.memoryBlock.delete).toHaveBeenCalledWith({ where: { id: ids[1] } });
  expect(tx.memoryBlock.update).toHaveBeenCalledTimes(1);
  expect(tx.memoryBlock.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: ids[2] }, data: { position: 1 } }));
  expect(tx.mediaAsset.update).toHaveBeenCalledWith({
    where: { id: assetId }, data: { status: 'ORPHANED', orphanedAt: expect.any(Date) },
  });
  expect(tx.activityLog.create).toHaveBeenCalledTimes(1);
  expect(tx.activityLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
    capsuleId, actorUserId: userId, action: 'BLOCK_DELETED',
    metadata: { blockId: ids[1], blockType: 'IMAGE', oldPosition: 1 },
  }) }));
  expect(afterCommit).toHaveBeenCalledTimes(1);
  expect(emit).not.toHaveBeenCalled();
  await commit();
  expect(emit).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith('block:deleted', { capsuleId, actorId: userId, ...result });
});

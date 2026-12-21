import { Injectable } from '@nestjs/common';
import { BlockType, MediaType, Prisma } from '@prisma/client';
import { CapsuleLockContext, CapsuleLockService } from '../../common/capsule-lock.service';
import { ApiError } from '../../common/errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { recordActivity } from '../activity/activity.service';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { RealtimeEventsService } from '../collaboration/realtime-events.service';
import { createInitialState, YjsDocumentService } from '../collaboration/yjs-document.service';
import { publicMedia } from '../media/media.service';
import { CreateBlockDto, EditBlockDto, ReorderBlockDto } from './blocks.dto';

const blockDetails = {
  creator: { select: { id: true, name: true } },
  mediaAsset: { select: { id: true, mediaType: true, originalFilename: true, mimeType: true, sizeBytes: true } },
} satisfies Prisma.MemoryBlockInclude;
type BlockRow = Prisma.MemoryBlockGetPayload<{ include: typeof blockDetails }>;

function present(row: BlockRow) {
  return {
    id: row.id, capsuleId: row.capsuleId, type: row.type, position: row.position,
    textContent: row.textContent, caption: row.caption, creator: row.creator,
    media: row.mediaAsset ? publicMedia(row.mediaAsset) : null, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

const invalid = (message: string) => new ApiError('VALIDATION_ERROR', message, 400);
const missing = () => new ApiError('BLOCK_NOT_FOUND', 'Block not found', 404);
const unavailableAsset = () => new ApiError('MEDIA_NOT_AVAILABLE', 'Media is no longer available to attach', 409);

function validateFields(type: BlockType, dto: EditBlockDto) {
  if (type === 'TEXT' && (dto.caption !== undefined || dto.mediaAssetId !== undefined))
    throw invalid('Text blocks cannot have captions or media');
  if (type !== 'TEXT' && dto.textContent !== undefined)
    throw invalid('Media blocks cannot have text content');
}

function ordered(tx: Prisma.TransactionClient, capsuleId: string) {
  return tx.memoryBlock.findMany({
    where: { capsuleId }, include: blockDetails, orderBy: [{ position: 'asc' }, { id: 'asc' }],
  });
}

@Injectable()
export class BlocksService {
  constructor(private readonly db: PrismaService, private readonly locks: CapsuleLockService,
    private readonly authz: CapsuleAuthzService, private readonly docs: YjsDocumentService,
    private readonly events: RealtimeEventsService) {}

  async list(capsuleId: string, userId: string) {
    return this.db.$transaction(async tx => {
      const capsule = await tx.capsule.findUnique({ where: { id: capsuleId } });
      await this.authz.authorizeForUser(tx, capsule, userId, 'readStory');
      return { blocks: (await ordered(tx, capsuleId)).map(present) };
    }, { ...transactionOptions, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async create(capsuleId: string, userId: string, dto: CreateBlockDto) {
    return this.edit(capsuleId, userId, dto.mediaAssetId, async (tx, ctx) => {
      validateFields(dto.type, dto);
      if (dto.type !== 'TEXT') {
        if (!dto.mediaAssetId) throw invalid('A media block requires an uploaded file');
        await this.attach(tx, capsuleId, userId, dto.mediaAssetId, dto.type);
      }

      const position = await tx.memoryBlock.count({ where: { capsuleId } });

      const initial = dto.type === 'TEXT' ? createInitialState(dto.textContent) : undefined;
      
      const block = await tx.memoryBlock.create({
        data: {
          capsuleId, creatorId: userId, position, type: dto.type, mediaAssetId: dto.mediaAssetId,
          textContent: initial?.textContent, caption: dto.caption?.trim(),
          documentState: initial ? { create: { yjsState: initial.yjsState, stateVector: initial.stateVector } } : undefined,
        },
        include: blockDetails,
      });
      await recordActivity(tx, { capsuleId: block.capsuleId, actorId: userId, action: 'BLOCK_CREATED',
        metadata: { blockId: block.id, blockType: block.type, newPosition: block.position } });
      if (ctx.capsule?.lastSealError) {
        await tx.capsule.update({ where: { id: capsuleId }, data: { lastSealError: null } });
        ctx.afterCommit(() => this.events.emit('capsule:settingsUpdated', { capsuleId: block.capsuleId, actorId: userId }));
      }
      const result = { block: present(block) };
      ctx.afterCommit(() => this.events.emit('block:created', { capsuleId: block.capsuleId, ...result, actorId: userId }));
      return result;
    });
  }

  async update(capsuleId: string, userId: string, id: string, dto: EditBlockDto) {
    return this.edit(capsuleId, userId, dto.mediaAssetId, async (tx, ctx) => {
      const block = await tx.memoryBlock.findUnique({ where: { id, capsuleId }, include: { documentState: true } });
      if (!block) throw missing();
      validateFields(block.type, dto);
      if (dto.textContent === undefined && dto.caption === undefined && dto.mediaAssetId === undefined)
        throw invalid('Supply at least one block field to change');

      if (dto.mediaAssetId && dto.mediaAssetId !== block.mediaAssetId && block.type !== 'TEXT') {
        await this.attach(tx, capsuleId, userId, dto.mediaAssetId, block.type);
        if (block.mediaAssetId) await this.orphan(tx, block.mediaAssetId);
      }

      const textUpdate = dto.textContent === undefined ? undefined : await this.docs.replaceTextInTx(tx, block, dto.textContent);
      const updated = textUpdate
        ? await tx.memoryBlock.findUniqueOrThrow({ where: { id: block.id }, include: blockDetails })
        : await tx.memoryBlock.update({
          where: { id: block.id },
          data: { caption: dto.caption === null ? null : dto.caption?.trim(), mediaAssetId: dto.mediaAssetId },
          include: blockDetails,
        });
      await recordActivity(tx, { capsuleId: updated.capsuleId, actorId: userId, action: 'BLOCK_UPDATED',
        metadata: { blockId: updated.id, blockType: updated.type } });
      const result = { block: present(updated) };
      const event = { capsuleId: block.capsuleId, actorId: userId };
      ctx.afterCommit(async () => {
        if (textUpdate) await this.events.emit('yjs:update', {
          ...event, blockId: block.id, update: textUpdate.update, revision: textUpdate.revision,
          textContent: updated.textContent, updatedAt: updated.updatedAt,
        });
        await this.events.emit('block:updated', { ...event, ...result });
      });
      return result;
    });
  }

  async reorder(capsuleId: string, userId: string, dto: ReorderBlockDto) {
    return this.edit(capsuleId, userId, undefined, async (tx, ctx) => {
      const rows = await ordered(tx, capsuleId);
      const index = rows.findIndex(row => row.id === dto.blockId.toLowerCase());
      if (index < 0) throw missing();
      if (dto.targetPosition < 0 || dto.targetPosition >= rows.length) throw invalid('Target position is outside the story');
      if (index === dto.targetPosition) return { blocks: rows.map(present) };
      const [row] = rows.splice(index, 1);
      rows.splice(dto.targetPosition, 0, row);
      const result = { blocks: await this.persistPositions(tx, rows) };
      await recordActivity(tx, { capsuleId: row.capsuleId, actorId: userId, action: 'BLOCK_REORDERED',
        metadata: { blockId: row.id, oldPosition: index, newPosition: dto.targetPosition } });
      ctx.afterCommit(() => this.events.emit('blocks:reordered', { capsuleId: row.capsuleId, ...result, actorId: userId }));
      return result;
    });
  }

  async remove(capsuleId: string, userId: string, id: string) {
    return this.edit(capsuleId, userId, undefined, async (tx, ctx) => {
      const rows = await ordered(tx, capsuleId);
      const index = rows.findIndex(row => row.id === id.toLowerCase());
      if (index < 0) throw missing();
      const [target] = rows.splice(index, 1);
      await tx.memoryBlock.delete({ where: { id } });
      if (target.mediaAssetId) await this.orphan(tx, target.mediaAssetId);
      const result = { deletedBlockId: target.id, blocks: await this.persistPositions(tx, rows) };
      await recordActivity(tx, { capsuleId: target.capsuleId, actorId: userId, action: 'BLOCK_DELETED',
        metadata: { blockId: target.id, blockType: target.type, oldPosition: index } });
      ctx.afterCommit(() => this.events.emit('block:deleted', { capsuleId: target.capsuleId, ...result, actorId: userId }));
      return result;
    });
  }

  private async edit<T>(capsuleId: string, userId: string, pendingAssetId: string | undefined,
    work: (tx: Prisma.TransactionClient, ctx: CapsuleLockContext) => Promise<T>) {
    const outcome = await this.locks.withCapsule(capsuleId, async (tx, context) => {
      try { await this.authz.authorizeForUser(tx, context.capsule, userId, 'editStory'); }
      catch (error) {
        if (!pendingAssetId || !(error instanceof ApiError) || error.code !== 'CAPSULE_NOT_DRAFT') throw error;
        await tx.mediaAsset.updateMany({
          where: { id: pendingAssetId, capsuleId, uploaderId: userId, status: 'UPLOADED' },
          data: { status: 'ORPHANED', orphanedAt: new Date() },
        });
        return { error };
      }
      return { data: await work(tx, context) };
    });
    if ('error' in outcome) throw outcome.error;
    return outcome.data;
  }

  private async attach(tx: Prisma.TransactionClient, capsuleId: string, userId: string, id: string, mediaType: MediaType) {
    const asset = await tx.mediaAsset.findUnique({ where: { id, capsuleId } });
    if (!asset || (asset.status === 'UPLOADED' && asset.uploaderId !== userId)) throw new ApiError('NOT_FOUND', 'Media not found', 404);
    if (asset.status !== 'UPLOADED') throw unavailableAsset();
    if (asset.mediaType !== mediaType) throw invalid('The media type does not match this block');

    // A cleanup transaction can win the row lock even while we hold the capsule lock.
    const changed = await tx.mediaAsset.updateMany({
      where: { id, capsuleId, uploaderId: userId, status: 'UPLOADED' },
      data: { status: 'ATTACHED' },
    });
    if (!changed.count) throw unavailableAsset();
  }

  private async orphan(tx: Prisma.TransactionClient, id: string) {
    await tx.mediaAsset.update({ where: { id }, data: { status: 'ORPHANED', orphanedAt: new Date() } });
  }

  private async persistPositions(tx: Prisma.TransactionClient, rows: BlockRow[]) {
    const blocks = [];
    for (const [position, row] of rows.entries()) {
      const result = row.position === position ? row : await tx.memoryBlock.update({
        where: { id: row.id }, data: { position }, include: blockDetails,
      });
      blocks.push(present(result));
    }
    return blocks;
  }
}

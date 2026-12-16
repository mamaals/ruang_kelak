import { Injectable } from '@nestjs/common';
import { DocumentState, MemoryBlock, Prisma } from '@prisma/client';
import * as Y from 'yjs';
import { CapsuleLockService } from '../../common/capsule-lock.service';
import { ApiError } from '../../common/errors';
import { STORY_TEXT_LIMIT, storyCharacters } from '../blocks/blocks.dto';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { RealtimeEventsService } from './realtime-events.service';

export const MAX_UPDATE_BYTES = 256 * 1024;
export const MAX_YJS_STATE_BYTES = 2 * 1024 * 1024;
type TextBlock = Pick<MemoryBlock, 'id' | 'textContent' | 'updatedAt'> & { documentState: DocumentState | null };
const documentDetails = { documentState: true } as const;
const missingBlock = () => new ApiError('BLOCK_NOT_FOUND', 'Block not found', 404);
const invalidText = () => new ApiError('VALIDATION_ERROR', 'Invalid story text or document update', 400);

function validateText(value: string) {
  if (!storyCharacters.test(value) || [...value].length > STORY_TEXT_LIMIT) throw invalidText();
}

function snapshot(doc: Y.Doc) {
  const yjsState = Buffer.from(Y.encodeStateAsUpdate(doc));
  if (yjsState.byteLength > MAX_YJS_STATE_BYTES)
    throw new ApiError('PAYLOAD_TOO_LARGE', 'Document history exceeds the maximum size', 413);
  return { yjsState, stateVector: Buffer.from(Y.encodeStateVector(doc)) };
}

function hydrate(doc: Y.Doc, block: Pick<TextBlock, 'textContent'> & { documentState?: DocumentState | null }) {
  const text = doc.getText('content');
  if (block.documentState) Y.applyUpdate(doc, block.documentState.yjsState);
  else if (block.textContent) text.insert(0, block.textContent);
  return text;
}

@Injectable()
export class YjsDocumentService {
  constructor(private readonly locks: CapsuleLockService, private readonly authz: CapsuleAuthzService,
    private readonly events: RealtimeEventsService) {}

  createInitialState(initialText = '') {
    validateText(initialText);
    const doc = new Y.Doc();
    try {
      hydrate(doc, { textContent: initialText });
      return { ...snapshot(doc), textContent: initialText };
    } finally { doc.destroy(); }
  }

  async replaceTextInTx(tx: Prisma.TransactionClient, block: TextBlock, nextText: string) {
    validateText(nextText);
    const doc = new Y.Doc();
    try {
      const text = hydrate(doc, block);
      const before = Y.encodeStateVector(doc);
      if (text.toString() !== nextText) {
        doc.transact(() => {
          text.delete(0, text.length);
          if (nextText) text.insert(0, nextText);
        });
      }
      const { revision } = await this.persist(tx, block, doc, nextText);
      return { revision, update: Buffer.from(Y.encodeStateAsUpdate(doc, before)) };
    } finally { doc.destroy(); }
  }

  async applyUpdate(capsuleId: string, blockId: string, userId: string, raw: unknown, socketId: string) {
    if (!(raw instanceof Uint8Array) || !raw.byteLength) throw invalidText();
    if (raw.byteLength > MAX_UPDATE_BYTES)
      throw new ApiError('PAYLOAD_TOO_LARGE', 'Document update too large', 413);

    return this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      await this.authz.authorizeForUser(tx, ctx.capsule, userId, 'editStory');
      const block = await this.findTextBlock(tx, capsuleId, blockId);
      const doc = new Y.Doc();
      try {
        const text = hydrate(doc, block);
        let changed = false;
        doc.once('update', () => { changed = true; });
        try { Y.applyUpdate(doc, raw); }
        catch { throw invalidText(); }

        // Accept only complete, plain-text edits to the content root.
        if (doc.share.size !== 1 || text._map.size || doc.store.pendingStructs || doc.store.pendingDs ||
            text.toDelta().some((part: { insert?: unknown; attributes?: unknown }) => typeof part.insert !== 'string' || part.attributes)) throw invalidText();
        const textContent = text.toString();
        validateText(textContent);
        if (!changed && block.documentState) {
          return { blockId, revision: block.documentState.revision, textContent, updatedAt: block.updatedAt };
        }

        const { row, revision } = await this.persist(tx, block, doc, textContent);
        ctx.afterCommit(() => this.events.emit('yjs:update', {
          capsuleId, blockId, update: Buffer.from(raw), revision, textContent, actorId: userId, updatedAt: row.updatedAt,
        }, socketId));
        return { blockId, revision, textContent, updatedAt: row.updatedAt };
      } finally { doc.destroy(); }
    });
  }

  async getCapsuleDocuments(tx: Prisma.TransactionClient, capsuleId: string) {
    const blocks = await tx.memoryBlock.findMany({ where: { capsuleId, type: 'TEXT' }, include: documentDetails });
    return Promise.all(blocks.map(block => this.readOrInitialize(tx, block)));
  }

  async getBlockDocument(capsuleId: string, blockId: string, userId: string) {
    return this.locks.withCapsule(capsuleId, async (tx, ctx) => {
      await this.authz.authorizeForUser(tx, ctx.capsule, userId, 'readStory');
      return this.readOrInitialize(tx, await this.findTextBlock(tx, capsuleId, blockId));
    });
  }

  private async findTextBlock(tx: Prisma.TransactionClient, capsuleId: string, id: string) {
    const block = await tx.memoryBlock.findUnique({ where: { id, capsuleId }, include: documentDetails });
    if (block?.type !== 'TEXT') throw missingBlock();
    return block;
  }

  private async readOrInitialize(tx: Prisma.TransactionClient, block: TextBlock) {
    const stored = block.documentState;
    if (stored) return { blockId: block.id, state: Buffer.from(stored.yjsState), revision: stored.revision };
    const { yjsState, stateVector } = this.createInitialState(block.textContent ?? '');
    await tx.documentState.create({ data: { blockId: block.id, yjsState, stateVector } });
    return { blockId: block.id, state: yjsState, revision: 0 };
  }

  private async persist(tx: Prisma.TransactionClient, block: TextBlock, doc: Y.Doc, textContent: string) {
    const data = { ...snapshot(doc), revision: (block.documentState?.revision ?? 0) + 1 };
    await tx.documentState.upsert({ where: { blockId: block.id }, create: { blockId: block.id, ...data }, update: data });
    const row = await tx.memoryBlock.update({ where: { id: block.id }, data: { textContent } });
    return { row, revision: data.revision };
  }
}

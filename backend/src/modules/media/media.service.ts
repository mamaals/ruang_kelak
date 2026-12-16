import { Injectable, Logger } from '@nestjs/common';
import { MediaAsset, MediaType, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { CapsuleLockService } from '../../common/capsule-lock.service';
import { prismaErrorCode } from '../../common/db-errors';
import { ApiError } from '../../common/errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { mediaByteLimit, mediaExtension, mediaExtensions } from './media-formats';
import { sniffMedia } from './media-sniff';
import { isMissingFile, MediaStorageService } from './media-storage.service';

type PublicMedia = Pick<MediaAsset, 'id' | 'mediaType' | 'originalFilename' | 'mimeType' | 'sizeBytes'>;

export function publicMedia(asset: PublicMedia) {
  return {
    id: asset.id, mediaType: asset.mediaType, originalFilename: asset.originalFilename,
    mimeType: asset.mimeType, sizeBytes: Number(asset.sizeBytes), url: '/media/' + asset.id,
  };
}

export function orphanCapsuleAssets(tx: Prisma.TransactionClient, capsuleId: string, now = new Date()) {
  return tx.mediaAsset.updateMany({
    where: { capsuleId, status: { in: ['ATTACHED', 'UPLOADED'] } },
    data: { status: 'ORPHANED', orphanedAt: now, capsuleId: null },
  });
}

const notFound = () => new ApiError('NOT_FOUND', 'Media not found', 404);

function originalFilename(name: string, ext: string) {
  const clean = posix.basename(name.replaceAll('\\', '/'))
    .replace(/[\p{Cc}\p{Cf}"']/gu, '').trim();
  return [...clean].slice(0, 255).join('') || 'upload.' + ext;
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(private readonly db: PrismaService, private readonly locks: CapsuleLockService,
    private readonly authz: CapsuleAuthzService, private readonly storage: MediaStorageService) {}

  async upload(capsuleId: string, userId: string, mediaType: MediaType, file?: Express.Multer.File) {
    if (!file || file.size <= 0) throw new ApiError('VALIDATION_ERROR', 'Select a non-empty file', 400);
    if (file.size > mediaByteLimit[mediaType]) throw new ApiError('PAYLOAD_TOO_LARGE', 'File exceeds maximum allowed size', 413);
    const mime = file.mimetype === 'image/svg+xml' ? undefined
      : sniffMedia(await this.storage.readStagedHead(file.path), mediaType);
    if (!mime) throw new ApiError('UNSUPPORTED_MEDIA_TYPE', 'Unsupported or mismatched media file format', 415);

    const id = randomUUID();
    const ext = mediaExtensions[mime];
    const storageKey = id.slice(0, 2) + '/' + id + '.' + ext;
    const values = {
      id, capsuleId, uploaderId: userId, mediaType, storageKey, mimeType: mime,
      originalFilename: originalFilename(file.originalname, ext), sizeBytes: BigInt(file.size),
    };

    await this.storage.promote(file.path, storageKey);
    let result;
    try {
      result = await this.locks.withCapsule(capsuleId, async (tx, context) => {
        try { await this.authz.authorizeForUser(tx, context.capsule, userId, 'editStory'); }
        catch (error) {
          if (!(error instanceof ApiError) || error.code !== 'CAPSULE_NOT_DRAFT') throw error;
          await tx.mediaAsset.create({ data: { ...values, status: 'ORPHANED', orphanedAt: new Date() } });
          return { error };
        }
        const asset = await tx.mediaAsset.create({ data: values });
        return { asset: { ...publicMedia(asset), capsuleId, status: asset.status, createdAt: asset.createdAt } };
      });
    } catch (error) {
      try {
        // Keep the file if the database committed before the connection failed.
        if (!await this.db.mediaAsset.findUnique({ where: { id }, select: { id: true } }))
          await this.storage.remove(storageKey);
      } catch (cleanupError) {
        this.logger.warn({ assetId: id, prismaCode: prismaErrorCode(cleanupError) }, 'Could not reconcile failed media upload');
      }
      if (prismaErrorCode(error) === 'P2003') throw notFound();
      throw error;
    }

    if (result.error) throw result.error;
    return { asset: result.asset };
  }

  async read(assetId: string, userId: string) {
    const asset = await this.db.$transaction(async tx => {
      const found = await tx.mediaAsset.findUnique({
        where: { id: assetId },
        include: { capsule: true, memoryBlock: { include: { capsule: true } } },
      });
      if (!found || found.status === 'ORPHANED' || found.status === 'DELETED') throw notFound();
      if (found.status === 'UPLOADED') {
        if (found.uploaderId !== userId || found.capsule?.status !== 'DRAFT') throw notFound();
        try { await this.authz.authorizeForUser(tx, found.capsule, userId, 'editStory'); }
        catch (error) {
          if (error instanceof ApiError && error.code === 'NOT_FOUND') throw notFound();
          throw error;
        }
      } else {
        const capsule = found.memoryBlock?.capsule;
        if (!capsule || capsule.id !== found.capsuleId) throw notFound();
        try { await this.authz.authorizeForUser(tx, capsule, userId, 'readStory'); }
        catch (error) {
          if (error instanceof ApiError && error.code === 'NOT_FOUND') throw notFound();
          throw error;
        }
      }
      return found;
    }, { ...transactionOptions, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });

    const ext = mediaExtension(asset.mimeType);
    if (!ext || !asset.storageKey.endsWith('.' + ext)) throw notFound();
    const file = await this.storage.openMedia(asset.storageKey).catch((error: unknown) => {
      if (isMissingFile(error)) throw notFound();
      throw error;
    });
    try {
      const { size } = await file.stat();
      if (size <= 0 || BigInt(size) !== asset.sizeBytes) throw notFound();
      return { file, size, ext, mime: asset.mimeType };
    } catch (error) {
      await file.close();
      throw error;
    }
  }
}

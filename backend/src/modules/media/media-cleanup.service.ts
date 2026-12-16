import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { CONFIG, Config } from '../../common/config/env';
import { prismaErrorCode } from '../../common/db-errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { MediaStorageService } from './media-storage.service';

const hourMs = 3_600_000;

@Injectable()
export class MediaCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediaCleanupService.name);
  private interval?: ReturnType<typeof setInterval>;
  private running?: Promise<number>;

  constructor(private readonly db: PrismaService, private readonly storage: MediaStorageService,
    @Inject(CONFIG) private readonly config: Config) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.interval = setInterval(() => {
      void this.sweepOrphans().catch((error: unknown) =>
        this.logger.warn({ prismaCode: prismaErrorCode(error) }, 'Media cleanup sweep failed'));
    }, hourMs).unref();
  }

  async onModuleDestroy() {
    clearInterval(this.interval);
    await this.running?.catch(() => {});
  }

  sweepOrphans(now = new Date()) {
    if (!this.running) this.running = this.sweep(now).finally(() => { this.running = undefined; });
    return this.running;
  }

  private async sweep(now: Date) {
    const cutoff = new Date(now.getTime() - this.config.mediaOrphanGraceHours * hourMs);
    const eligible: Prisma.MediaAssetWhereInput = {
      memoryBlock: null,
      OR: [
        { status: 'ORPHANED', orphanedAt: { lte: cutoff } },
        { status: 'UPLOADED', createdAt: { lte: cutoff } },
      ],
    };
    let removed = 0;
    let lastId: string | undefined;
    for (;;) {
      const batch = await this.db.mediaAsset.findMany({
        where: { ...eligible, ...(lastId ? { id: { gt: lastId } } : {}) },
        select: { id: true }, orderBy: { id: 'asc' }, take: 100,
      });
      for (const { id } of batch) {
        try {
          const deleted = await this.db.$transaction(async tx => {
            await tx.$queryRaw`SELECT id FROM media_assets WHERE id = ${id}::uuid FOR UPDATE`;
            const asset = await tx.mediaAsset.findFirst({ where: { id, ...eligible }, select: { storageKey: true } });
            if (!asset) return false;
            await this.storage.remove(asset.storageKey);
            await tx.mediaAsset.update({ where: { id }, data: { status: 'DELETED' } });
            return true;
          }, transactionOptions);
          if (deleted) removed++;
        } catch (error) {
          this.logger.warn({ assetId: id, prismaCode: prismaErrorCode(error) }, 'Orphan media cleanup failed');
        }
      }
      if (batch.length < 100) return removed;
      lastId = batch[batch.length - 1].id;
    }
  }
}

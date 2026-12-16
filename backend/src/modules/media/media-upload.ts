import { CallHandler, CanActivate, ExecutionContext, Injectable, Logger, NestInterceptor, ParseUUIDPipe } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsEnum } from 'class-validator';
import { MediaType } from '@prisma/client';
import { diskStorage } from 'multer';
import { basename, dirname } from 'node:path';
import { catchError, from, mergeMap, throwError } from 'rxjs';
import { AuthRequest } from '../auth/guards';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { PrismaService } from '../../common/prisma.service';
import { mediaByteLimit } from './media-formats';
import { MediaStorageService } from './media-storage.service';

type StagedRequest = AuthRequest & { stagingPath: string };

export class UploadMediaDto {
  @IsEnum(MediaType)
  mediaType!: MediaType;
}

@Injectable()
export class DraftEditorUploadGuard implements CanActivate {
  constructor(private readonly db: PrismaService, private readonly authz: CapsuleAuthzService,
    private readonly storage: MediaStorageService) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<StagedRequest>();
    const capsuleId = await new ParseUUIDPipe().transform(req.params.capsuleId as string, { type: 'param' });
    const capsule = await this.db.capsule.findUnique({
      where: { id: capsuleId }, select: { id: true, ownerId: true, status: true },
    });
    await this.authz.authorizeForUser(this.db, capsule, req.userId, 'editStory');
    req.stagingPath = await this.storage.createStagingPath();
    return true;
  }
}

@Injectable()
export class StagedUploadCleanup implements NestInterceptor {
  private readonly logger = new Logger(StagedUploadCleanup.name);
  constructor(private readonly storage: MediaStorageService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<StagedRequest>();
    const cleanup = async () => {
      try { await this.storage.discardStaged(req.stagingPath); }
      catch { this.logger.warn('Could not remove staged media upload'); }
    };
    return next.handle().pipe(
      mergeMap(async (value: unknown) => { await cleanup(); return value; }),
      catchError((error: unknown) => from(cleanup()).pipe(mergeMap(() => throwError(() => error)))),
    );
  }
}

export const StageMediaFile = FileInterceptor('file', {
  storage: diskStorage({
    destination: (req, _file, done) => done(null, dirname((req as StagedRequest).stagingPath)),
    filename: (req, _file, done) => done(null, basename((req as StagedRequest).stagingPath)),
  }),
  // Busboy treats the limit as exclusive. The extra byte lets a 100 MiB file pass exactly.
  limits: { fileSize: mediaByteLimit.VIDEO + 1, files: 1, fields: 1, parts: 3, fieldSize: 64 },
});

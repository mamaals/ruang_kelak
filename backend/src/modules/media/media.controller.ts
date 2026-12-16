import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { AuthRequest, JwtAuthGuard } from '../auth/guards';
import { mediaRange } from './media-range';
import { MediaService } from './media.service';
import { DraftEditorUploadGuard, StagedUploadCleanup, StageMediaFile, UploadMediaDto } from './media-upload';

@Controller()
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('capsules/:capsuleId/media')
  @UseGuards(JwtAuthGuard, DraftEditorUploadGuard)
  @UseInterceptors(StagedUploadCleanup, StageMediaFile)
  upload(@Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Req() req: AuthRequest,
    @Body() dto: UploadMediaDto, @UploadedFile() file?: Express.Multer.File) {
    return this.media.upload(capsuleId, req.userId, dto.mediaType, file);
  }

  @Get('media/:assetId')
  @UseGuards(JwtAuthGuard)
  async download(@Param('assetId', ParseUUIDPipe) id: string, @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response) {
    const { file, size, mime, ext } = await this.media.read(id, req.userId);
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' });
    let range;
    try { range = mediaRange(req.headers.range, size); }
    catch (error) {
      await file.close();
      res.set('Content-Range', 'bytes */' + size);
      throw error;
    }

    if (range) {
      res.status(206);
      res.set('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + size);
    }

    const stream = file.createReadStream(range);
    return new StreamableFile(stream, {
      type: mime, disposition: 'inline; filename="media.' + ext + '"',
      length: range ? range.end - range.start + 1 : size,
    });
  }
}

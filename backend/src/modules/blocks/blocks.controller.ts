import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthRequest, JwtAuthGuard } from '../auth/guards';
import { CreateBlockDto, EditBlockDto, ReorderBlockDto } from './blocks.dto';
import { BlocksService } from './blocks.service';

@Controller('capsules/:capsuleId/blocks')
@UseGuards(JwtAuthGuard)
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  @Get()
  list(@Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Req() req: AuthRequest) {
    return this.blocks.list(capsuleId, req.userId);
  }

  @Post()
  create(@Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Req() req: AuthRequest, @Body() dto: CreateBlockDto) {
    return this.blocks.create(capsuleId, req.userId, dto);
  }

  @Post('reorder')
  @HttpCode(200)
  reorder(@Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Req() req: AuthRequest, @Body() dto: ReorderBlockDto) {
    return this.blocks.reorder(capsuleId, req.userId, dto);
  }

  @Patch(':blockId')
  update(@Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Param('blockId', ParseUUIDPipe) blockId: string,
    @Req() req: AuthRequest, @Body() dto: EditBlockDto) {
    return this.blocks.update(capsuleId, req.userId, blockId, dto);
  }

  @Delete(':blockId')
  remove(@Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Param('blockId', ParseUUIDPipe) blockId: string,
    @Req() req: AuthRequest) {
    return this.blocks.remove(capsuleId, req.userId, blockId);
  }
}

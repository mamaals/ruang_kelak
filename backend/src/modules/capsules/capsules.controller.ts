import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthRequest, JwtAuthGuard } from '../auth/guards';
import { CreateCapsuleDto, ListCapsulesQuery, RenameCapsuleDto } from './capsules.dto';
import { CapsulesService } from './capsules.service';

@Controller('capsules')
@UseGuards(JwtAuthGuard)
export class CapsulesController {
  constructor(private readonly capsules: CapsulesService) {}

  @Post() @HttpCode(201)
  async create(@Req() req: AuthRequest, @Body() dto: CreateCapsuleDto) {
    return { capsule: await this.capsules.create(req.userId, dto.title) };
  }

  @Get()
  list(@Req() req: AuthRequest, @Query() query: ListCapsulesQuery) { return this.capsules.list(req.userId, query); }

  @Get(':capsuleId')
  async get(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) id: string) {
    return { capsule: await this.capsules.get(req.userId, id) };
  }

  @Patch(':capsuleId')
  async rename(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) id: string, @Body() dto: RenameCapsuleDto) {
    return { capsule: await this.capsules.rename(req.userId, id, dto.title) };
  }

  @Delete(':capsuleId') @HttpCode(204)
  async remove(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) id: string) {
    await this.capsules.deleteDraft(req.userId, id);
  }
}

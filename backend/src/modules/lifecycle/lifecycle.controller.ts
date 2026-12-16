import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthRequest, JwtAuthGuard } from '../auth/guards';
import { SettingsDto } from './lifecycle.dto';
import { CapsuleLifecycleService } from './lifecycle.service';

@Controller('capsules/:capsuleId')
@UseGuards(JwtAuthGuard)
export class LifecycleController {
  constructor(private readonly lifecycle: CapsuleLifecycleService) {}

  @Get('settings')
  settings(@Param('capsuleId', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return this.lifecycle.settings(id, req.userId);
  }

  @Get('dependency-candidates')
  candidates(@Param('capsuleId', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return this.lifecycle.candidates(id, req.userId);
  }

  @Patch('settings')
  save(@Param('capsuleId', ParseUUIDPipe) id: string, @Req() req: AuthRequest, @Body() dto: SettingsDto) {
    return this.lifecycle.saveSettings(id, req.userId, dto);
  }

  @Post('seal')
  @HttpCode(200)
  seal(@Param('capsuleId', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return this.lifecycle.sealCapsule(id, { type: 'USER', userId: req.userId });
  }

  @Post('conditions/:conditionId/approvals')
  @HttpCode(200)
  approve(@Param('capsuleId', ParseUUIDPipe) id: string, @Param('conditionId', ParseUUIDPipe) conditionId: string,
    @Req() req: AuthRequest) {
    return this.lifecycle.approveCondition(id, conditionId, req.userId);
  }
}

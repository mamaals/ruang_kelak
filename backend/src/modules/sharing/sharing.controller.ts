import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { AuthRequest, JwtAuthGuard } from '../auth/guards';
import { SharingEmailDto } from './sharing.dto';
import { SharingService } from './sharing.service';
import { SharingThrottle, SharingThrottleGuard } from './sharing-throttle.guard';

@Controller('capsules/:capsuleId')
@UseGuards(JwtAuthGuard, SharingThrottleGuard)
export class SharingController {
  constructor(private readonly sharing: SharingService) {}

  @Get('invitations')
  sent(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string) {
    return this.sharing.listSent(capsuleId, req.userId);
  }

  @Post('invitations') @SharingThrottle('invite')
  invite(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Body() dto: SharingEmailDto) {
    return this.sharing.invite(capsuleId, req.userId, dto.email);
  }

  @Delete('invitations/:invitationId') @HttpCode(204)
  revoke(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string) {
    return this.sharing.revoke(capsuleId, req.userId, invitationId);
  }

  @Get('members')
  members(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string) {
    return this.sharing.listMembers(capsuleId, req.userId);
  }

  @Delete('members/me') @HttpCode(204)
  leave(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string) {
    return this.sharing.endMembership(capsuleId, req.userId);
  }

  @Delete('members/:memberId') @HttpCode(204)
  remove(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string) {
    return this.sharing.endMembership(capsuleId, req.userId, memberId);
  }

  @Get('recipients')
  recipients(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string) {
    return this.sharing.listRecipients(capsuleId, req.userId);
  }

  @Post('recipients')
  grant(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string, @Body() dto: SharingEmailDto) {
    return this.sharing.grant(capsuleId, req.userId, dto.email);
  }

  @Delete('recipients/:recipientId') @HttpCode(204)
  revokeRecipient(@Req() req: AuthRequest, @Param('capsuleId', ParseUUIDPipe) capsuleId: string,
    @Param('recipientId', ParseUUIDPipe) recipientId: string) {
    return this.sharing.revokeGrant(capsuleId, req.userId, recipientId);
  }
}

@Controller('invitations')
@UseGuards(JwtAuthGuard, SharingThrottleGuard)
export class InvitationsController {
  constructor(private readonly sharing: SharingService) {}

  @Get()
  inbox(@Req() req: AuthRequest) { return this.sharing.inbox(req.userId); }

  @Post(':invitationId/accept') @HttpCode(200) @SharingThrottle('inviteRespond')
  accept(@Req() req: AuthRequest, @Param('invitationId', ParseUUIDPipe) invitationId: string) {
    return this.sharing.respond(invitationId, req.userId, true);
  }

  @Post(':invitationId/decline') @HttpCode(200) @SharingThrottle('inviteRespond')
  decline(@Req() req: AuthRequest, @Param('invitationId', ParseUUIDPipe) invitationId: string) {
    return this.sharing.respond(invitationId, req.userId, false);
  }
}

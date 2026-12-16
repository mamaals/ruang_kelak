import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';

@Injectable()
export class InvitationNotificationSeam {
  private readonly logger = new Logger(InvitationNotificationSeam.name);

  async queue(_tx: Prisma.TransactionClient, invitation: { id: string; capsuleId: string }) {
    // Phase 7 replaces this hook with a transactional outbox write.
    this.logger.log({ invitationId: invitation.id, capsuleId: invitation.capsuleId }, 'Invitation notification requested');
  }
}

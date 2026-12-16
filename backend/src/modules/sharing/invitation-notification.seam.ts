import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class InvitationNotificationSeam {
  constructor(private readonly notifications: NotificationsService) {}

  queue(tx: Prisma.TransactionClient, invitation: { id: string; capsuleId: string }) {
    return this.notifications.invitation(tx, invitation.id);
  }
}

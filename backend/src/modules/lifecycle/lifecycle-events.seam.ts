import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';

export type ActorContext = { type: 'USER'; userId: string } | { type: 'SYSTEM' };

@Injectable()
export class LifecycleEventsSeam {
  constructor(private readonly notifications: NotificationsService) {}

  onSealed(tx: Prisma.TransactionClient, event: { capsuleId: string; actor: ActorContext; sealedAt: Date }) {
    return this.notifications.lifecycle(tx, event.capsuleId, 'CAPSULE_SEALED', event.sealedAt);
  }

  onUnlocked(tx: Prisma.TransactionClient, event: { capsuleId: string; unlockedAt: Date }) {
    return this.notifications.lifecycle(tx, event.capsuleId, 'CAPSULE_UNLOCKED', event.unlockedAt);
  }
}

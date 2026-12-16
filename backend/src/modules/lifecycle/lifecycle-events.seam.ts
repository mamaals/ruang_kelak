import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export type ActorContext = { type: 'USER'; userId: string } | { type: 'SYSTEM' };

@Injectable()
export class LifecycleEventsSeam {
  private readonly logger = new Logger(LifecycleEventsSeam.name);

  async onSealed(_tx: Prisma.TransactionClient, event: { capsuleId: string; actor: ActorContext; sealedAt: Date }) {
    // Phase 7 will write the notification outbox inside this transaction.
    this.logger.log({ capsuleId: event.capsuleId }, 'Sealing notification requested');
  }

  async onUnlocked(_tx: Prisma.TransactionClient, event: { capsuleId: string; unlockedAt: Date }) {
    this.logger.log({ capsuleId: event.capsuleId }, 'Opening notification requested');
  }
}

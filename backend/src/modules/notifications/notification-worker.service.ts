import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { Notification } from '@prisma/client';
import { CONFIG, Config } from '../../common/config/env';
import { prismaErrorCode } from '../../common/db-errors';
import { PrismaService, transactionOptions } from '../../common/prisma.service';
import { MailTransport } from './mail-transport';
import { notificationMessage } from './notification-template';

const LEASE_MS = 5 * 60 * 1000;
const SAFE_MAIL_CODES = new Set(['EAUTH', 'ECONNECTION', 'ECONNRESET', 'EDNS', 'EENVELOPE', 'EMESSAGE', 'ESOCKET', 'ETIMEDOUT', 'ETLS']);
type Claimed = Pick<Notification, 'id' | 'capsuleId' | 'eventType' | 'recipientEmail' | 'payload' | 'attempts' | 'maxAttempts'>;

function safeMailError(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  return typeof code === 'string' && SAFE_MAIL_CODES.has(code) ? 'Mail delivery failed (' + code + ')' : 'Mail delivery failed';
}

@Injectable()
export class NotificationWorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NotificationWorkerService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(private readonly db: PrismaService, private readonly mail: MailTransport,
    @Inject(CONFIG) private readonly config: Config) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.config.notificationPollIntervalMs).unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    return this.running;
  }

  async processDue(now = new Date(), batchSize = 20) {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new RangeError('Invalid notification batch size');
    const stale = new Date(now.getTime() - LEASE_MS);
    const claimed = await this.db.$transaction(async tx => {
      await tx.$executeRaw`
        UPDATE notifications SET status = 'DEAD', last_error = 'Delivery lease expired', updated_at = ${now}
        WHERE status = 'PROCESSING' AND updated_at <= ${stale} AND attempts >= max_attempts`;
      return tx.$queryRaw<Claimed[]>`
        WITH due AS (
          SELECT id FROM notifications
          WHERE attempts < max_attempts AND (
            (status IN ('PENDING', 'FAILED') AND next_retry_at <= ${now})
            OR (status = 'PROCESSING' AND updated_at <= ${stale})
          )
          ORDER BY next_retry_at, id
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE notifications AS n SET status = 'PROCESSING', attempts = n.attempts + 1, updated_at = ${now}
        FROM due WHERE n.id = due.id
        RETURNING n.id, n.capsule_id AS "capsuleId", n.event_type AS "eventType", n.recipient_email AS "recipientEmail",
          n.payload, n.attempts, n.max_attempts AS "maxAttempts"`;
    }, transactionOptions);

    const results = await Promise.allSettled(claimed.map(row => this.deliver(row, now)));
    for (const result of results) if (result.status === 'rejected') this.logFailure(result.reason);
    return claimed.length;
  }

  private async deliver(row: Claimed, startedAt: Date) {
    const where = { id: row.id, status: 'PROCESSING' as const, attempts: row.attempts };
    try {
      await this.mail.send(notificationMessage(row, this.config.mail.appOrigin));
    } catch (error) {
      const delay = Math.min(this.config.notificationBackoffBaseMs * 2 ** (row.attempts - 1), 3_600_000);
      await this.db.notification.updateMany({ where, data: {
        status: row.attempts >= row.maxAttempts ? 'DEAD' : 'FAILED', lastError: safeMailError(error),
        nextRetryAt: new Date(Math.max(startedAt.getTime(), Date.now()) + delay),
      } });
      return;
    }
    // attempts is the claim version. A stale sender may not overwrite a newer claim.
    await this.db.notification.updateMany({ where, data: { status: 'SENT', sentAt: new Date(), lastError: null } });
  }

  private tick() {
    if (this.running) return;
    this.running = this.processDue().then(() => {}).catch(error => this.logFailure(error))
      .finally(() => { this.running = undefined; });
  }

  private logFailure(error: unknown) {
    this.logger.error({ prismaCode: prismaErrorCode(error) }, 'Notification worker could not persist processing state');
  }
}

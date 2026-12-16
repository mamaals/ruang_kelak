import { Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Config } from '../../common/config/env';

export const notificationSubjects = {
  INVITATION_SENT: 'You are invited to a Ruang Kelak capsule',
  CAPSULE_SEALED: 'A Ruang Kelak capsule was sealed',
  CAPSULE_UNLOCKED: 'A Ruang Kelak capsule is ready to open',
} as const;
type NotificationSubject = typeof notificationSubjects[keyof typeof notificationSubjects];
export type MailMessage = { to: string; subject: NotificationSubject; text: string; html?: string; messageId?: string };
type DeliveredMail = MailMessage & { from: string; sentAt: Date };

export abstract class MailTransport {
  abstract send(message: MailMessage): Promise<void>;
}

export class MemoryMailTransport extends MailTransport {
  private readonly delivered: DeliveredMail[] = [];
  private remainingFailures = 0;
  private persistentFailure?: Error;

  constructor(private readonly from: string) { super(); }

  failNext(count: number) { this.remainingFailures = count; }
  alwaysFail(error?: Error) { this.persistentFailure = error; }
  sent() { return this.delivered.slice(); }
  clear() {
    this.delivered.length = 0;
    this.remainingFailures = 0;
    this.persistentFailure = undefined;
  }

  async send(message: MailMessage) {
    if (this.persistentFailure) throw this.persistentFailure;
    if (this.remainingFailures > 0) {
      this.remainingFailures--;
      throw new Error('Simulated mail delivery failure');
    }
    this.delivered.push({ ...message, from: this.from, sentAt: new Date() });
  }
}

export class LogMailTransport extends MailTransport {
  private readonly logger = new Logger(LogMailTransport.name);

  async send(message: MailMessage) {
    const domain = message.to.slice(message.to.lastIndexOf('@') + 1);
    this.logger.log({ event: 'mail_logged', subject: message.subject,
      recipientDomain: /^[a-z0-9.-]+$/i.test(domain) ? domain : undefined });
  }
}

export class SmtpMailTransport extends MailTransport {
  private readonly transport: nodemailer.Transporter;

  constructor(private readonly config: Config['mail']) {
    super();
    const { host, port, secure, user, password } = config.smtp;
    const localUnauthenticated = !user && ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase());
    this.transport = nodemailer.createTransport({
      host, port, secure, requireTLS: !secure && !localUnauthenticated,
      auth: user && password ? { user, pass: password } : undefined,
      tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
      disableFileAccess: true, disableUrlAccess: true,
    });
  }

  async send(message: MailMessage) {
    await this.transport.sendMail({ ...message, from: this.config.from });
  }
}

export function createMailTransport(config: Config) {
  switch (config.mail.transport) {
    case 'test': return new MemoryMailTransport(config.mail.from);
    case 'smtp': return new SmtpMailTransport(config.mail);
    case 'log': return new LogMailTransport();
  }
}

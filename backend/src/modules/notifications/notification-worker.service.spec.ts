import { randomUUID } from 'node:crypto';
import { readConfig } from '../../common/config/env';
import type { PrismaService } from '../../common/prisma.service';
import { MailTransport } from './mail-transport';
import { NotificationWorkerService } from './notification-worker.service';

function fixture(error: Error, attempts: number) {
  const now = new Date(Date.now() + 100_000);
  const row = { id: randomUUID(), capsuleId: randomUUID(), eventType: 'CAPSULE_SEALED', recipientEmail: 'reader@example.test',
    payload: { capsuleTitle: 'Story' }, attempts, maxAttempts: 3 };
  const updateMany = jest.fn();
  const tx = { $executeRaw: jest.fn(), $queryRaw: jest.fn().mockResolvedValue([row]) };
  const db = { $transaction: jest.fn(async work => work(tx)), notification: { updateMany } };
  const send = jest.fn().mockRejectedValue(error);
  const config = readConfig({ JWT_ACCESS_SECRET: randomUUID(), REFRESH_TOKEN_PEPPER: randomUUID() });
  const worker = new NotificationWorkerService(db as unknown as PrismaService, { send } as unknown as MailTransport, config);
  return { worker, now, row, updateMany, send };
}

it('uses a fenced claim, exponential backoff, and only safe provider codes', async () => {
  const secret = 'SMTP failed for reader@example.test\nuser=secret';
  const { worker, now, row, updateMany, send } = fixture(Object.assign(new Error(secret), { code: 'EAUTH' }), 2);
  await expect(worker.processDue(now)).resolves.toBe(1);
  expect(send).toHaveBeenCalledTimes(1);
  expect(updateMany).toHaveBeenCalledWith({ where: { id: row.id, status: 'PROCESSING', attempts: 2 },
    data: { status: 'FAILED', lastError: 'Mail delivery failed (EAUTH)', nextRetryAt: new Date(+now + 10_000) } });
});

it('marks a final failed attempt dead without retaining arbitrary provider messages or codes', async () => {
  const { worker, now, updateMany } = fixture(Object.assign(new Error('payload contains password'), { code: 'unsafe token' }), 3);
  await worker.processDue(now);
  expect(updateMany.mock.calls[0][0].data).toMatchObject({ status: 'DEAD', lastError: 'Mail delivery failed',
    nextRetryAt: new Date(+now + 20_000) });
  await expect(worker.processDue(now, 0)).rejects.toThrow('Invalid notification batch size');
});

import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { readConfig } from '../../common/config/env';
import { PrismaService } from '../../common/prisma.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { LoginFailures } from './login-failures';

function fixture() {
  const passwords = { hash: jest.fn().mockResolvedValue('dummy'), verify: jest.fn().mockResolvedValue(false) };
  const credentials = jest.fn();
  const refreshToken = { updateMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'new' }), update: jest.fn() };
  const tx = { $queryRaw: jest.fn(), refreshToken };
  const commit = jest.fn();
  const db = { refreshToken, $transaction: jest.fn(async (work: (t: typeof tx) => Promise<unknown>) => {
    const result = await work(tx);
    commit(result);
    return result;
  }) };
  const failures = { check: jest.fn(), fail: jest.fn(), clear: jest.fn() };
  const config = readConfig({ JWT_ACCESS_SECRET: randomBytes(32).toString('hex'), REFRESH_TOKEN_PEPPER: randomBytes(32).toString('hex') });
  const user = { id: '1', email: 'a@example.test', name: 'A', createdAt: new Date() };
  const users = { credentials, get: jest.fn().mockResolvedValue(user), create: jest.fn().mockResolvedValue(user) };
  const auth = new AuthService(db as unknown as PrismaService, users as unknown as UsersService, passwords,
    new JwtService(), failures as unknown as LoginFailures, config);
  return { auth, passwords, credentials, tx, commit, db, failures, user };
}
const raw = 'a'.repeat(43);
const row = { id: 'old', user_id: '1', family_id: 'family', expires_at: new Date(Date.now() + 300000),
  absolute_expires_at: new Date(Date.now() + 310000), revoked_at: null, replaced_by_token_id: null };
it('does dummy verification and counts unknown and registered failures equally', async () => {
  const { auth, passwords, credentials, failures } = fixture();
  await auth.onModuleInit();
  credentials.mockResolvedValueOnce(null).mockResolvedValueOnce({ passwordHash: 'real' });
  const dto = { email: 'a@example.test', password: 'wrong password' };
  for (const hash of ['dummy', 'real']) {
    await expect(auth.login(dto)).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(passwords.verify).toHaveBeenLastCalledWith(hash, dto.password);
  }
  expect(failures.fail.mock.calls).toEqual([[dto.email], [dto.email]]);
});
it('issues a public profile and stores only a digest', async () => {
  const { auth, user, passwords, credentials, db } = fixture();
  credentials.mockResolvedValue({ ...user, passwordHash: 'real' });
  passwords.verify.mockResolvedValue(true);
  expect(await auth.register({ ...user, password: 'a password' })).toEqual({ user });
  const result = await auth.login({ email: user.email, password: 'a password' });
  expect(result.body.user).toEqual(user);
  expect(db.refreshToken.create.mock.calls[0][0].data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  expect(result.refresh.raw).toHaveLength(43);
});
it('commits family revocation before returning the reuse error', async () => {
  const { auth, tx, commit } = fixture();
  tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{
    ...row, expires_at: new Date(Date.now() - 86400000), revoked_at: new Date(Date.now() - 8 * 86400000),
  }]);
  await expect(auth.refresh(raw)).rejects.toMatchObject({ code: 'REFRESH_TOKEN_INVALID' });
  expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({ where: { familyId: row.family_id, revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  expect(commit).toHaveBeenCalledWith({ outcome: 'REUSED', familyId: row.family_id });
});
it('caps the rotated cookie at the family deadline', async () => {
  const { auth, tx, db } = fixture();
  tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([row]);
  const result = await auth.refresh(raw);
  expect(result.refresh.expiresAt).toEqual(row.absolute_expires_at);
  expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { maxWait: 5000, timeout: 10000 });
  expect(tx.refreshToken.update).toHaveBeenCalledWith({ where: { id: row.id }, data: { revokedAt: expect.any(Date), replacedByTokenId: 'new' } });
});
it('uses a non-key-update lock for the user and an update lock for the token', async () => {
  const { auth, tx } = fixture();
  tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([row]);
  await auth.logout(raw);
  const [userQuery] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray];
  const [tokenQuery] = tx.$queryRaw.mock.calls[1] as [TemplateStringsArray];
  expect(userQuery.join('?')).toMatch(/FROM users\b[\s\S]*FOR NO KEY UPDATE$/);
  expect(tokenQuery.join('?')).toMatch(/FROM refresh_tokens\b[\s\S]*FOR UPDATE$/);
});

afterEach(() => jest.restoreAllMocks());

it.each(['P2028', 'P2034', 'P1017', 'P2024'])('retries logout once after Prisma %s', async code => {
  const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  const { auth, tx, db } = fixture();
  db.$transaction.mockRejectedValueOnce(Object.assign(new Error('Transient failure'), { code }));
  tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([row]);

  await expect(auth.logout(raw)).resolves.toBeUndefined();
  expect(db.$transaction).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith({ prismaCode: code }, 'Retrying logout after transient error');
  expect(db.$transaction).toHaveBeenNthCalledWith(1, expect.any(Function), { maxWait: 5000, timeout: 10000 });
  expect(db.$transaction).toHaveBeenNthCalledWith(2, expect.any(Function), { maxWait: 5000, timeout: 10000 });
  expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
    where: { familyId: row.family_id, revokedAt: null }, data: { revokedAt: expect.any(Date) },
  });
});

it('propagates a permanent failure or a second transient failure during logout', async () => {
  const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  const { auth, db } = fixture();
  const timeout = Object.assign(new Error('Transaction timed out'), { code: 'P2028' });
  const permanent = Object.assign(new Error('Unexpected database failure'), { code: 'P2003' });

  db.$transaction.mockRejectedValueOnce(permanent);
  await expect(auth.logout(raw)).rejects.toBe(permanent);
  expect(db.$transaction).toHaveBeenCalledTimes(1);
  expect(warn).not.toHaveBeenCalled();

  db.$transaction.mockClear().mockRejectedValueOnce(timeout).mockRejectedValueOnce(timeout);
  await expect(auth.logout(raw)).rejects.toBe(timeout);
  expect(db.$transaction).toHaveBeenCalledTimes(2);
});

it('rejects missing, expired or unknown refresh; logout is idempotent', async () => {
  const { auth, tx, db } = fixture();
  await expect(auth.refresh()).rejects.toMatchObject({ code: 'REFRESH_TOKEN_INVALID' });
  await auth.logout();
  expect(db.$transaction).not.toHaveBeenCalled();
  for (const result of [[], [{ ...row, expires_at: new Date(0) }], [{ ...row, absolute_expires_at: new Date(0) }]]) {
    tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce(result);
    await expect(auth.refresh(raw)).rejects.toMatchObject({ code: 'REFRESH_TOKEN_INVALID' });
  }
  tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([row]);
  await auth.logout(raw);
  await auth.logout(raw);
  expect(tx.refreshToken.updateMany).toHaveBeenCalledTimes(1);
});

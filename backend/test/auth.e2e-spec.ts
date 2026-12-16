import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'node:crypto';
import { PrismaService } from '../src/common/prisma.service';
import { CONFIG, Config } from '../src/common/config/env';
import { AuthService } from '../src/modules/auth/auth.service';
import { jwtScope } from '../src/modules/auth/guards';
import { api, authHeader, cookieOf, createTestApp, createTestUser, csrf, endpoint, fixture, loginAndGetTokens, resetDatabase, root } from './helpers/app';

let app: INestApplication, db: PrismaService;
beforeAll(async () => { ({ app, db } = await createTestApp()); });
beforeEach(async () => resetDatabase(db));
afterAll(async () => { await app?.close(); await db?.$disconnect(); });
const me = () => api(app).get(root + '/users/me');
const rotate = (cookie: string) => api(app).post(endpoint('refresh')).set(csrf).set('Cookie', cookie);
const logout = (cookie?: string) => {
  const req = api(app).post(endpoint('logout')).set(csrf);
  return cookie ? req.set('Cookie', cookie) : req;
};
async function session() { await createTestUser(app); return loginAndGetTokens(app); }

it('QA-101/102 T-SEC-12/14 checks migrated DB, CORS, request ID and headers', async () => {
  const health = await api(app).get(root + '/health').set({ Origin: csrf.Origin, 'X-Request-Id': 'qa-health' }).expect(200);
  expect(health.body).toMatchObject({ status: 'ok', db: 'up' });
  expect(health.headers).toMatchObject({ 'x-request-id': 'qa-health', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff',
    'access-control-allow-origin': csrf.Origin, 'access-control-allow-credentials': 'true' });
  expect(health.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  expect(health.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  const forbidden = await api(app).options(endpoint('login')).set({ Origin: 'https://other.test', 'Access-Control-Request-Method': 'POST' });
  expect(forbidden.headers['access-control-allow-origin']).toBeUndefined();
});

it('QA-103/202 T-SEC-04/16 rejects invalid fields without SQL or leaked values', async () => {
  const invalid = [{ name: '  ' }, { email: 'invalid' }, { email: 'Å@example.com' }, { email: 'K@example.com' },
    { email: 'a'.repeat(255) + '@x.test' }, { password: 'short' }, { password: ' '.repeat(12) },
    { password: 'a'.repeat(129) }, { role: 'owner' }, { passwordHash: 'unexpected' }, { id: 'unexpected' }, { name: 123 }];
  for (const patch of invalid) {
    const res = await api(app).post(endpoint('register')).send({ ...fixture, ...patch }).expect(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400, path: endpoint('register'), details: expect.any(Array) });
    expect(res.text).not.toMatch(/Prisma|stackTrace|INSERT INTO/);
  }
  expect(await db.user.count()).toBe(0);
});

it('QA-201/203/204 T-SEC-05/06 persists one normalized user on racing registrations', async () => {
  const inputs = [fixture, { ...fixture, email: '  READER@Example.TEST  ' }];
  const results = await Promise.all(inputs.map(data => api(app).post(endpoint('register')).send(data)));
  expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  const user = await db.user.findUniqueOrThrow({ where: { email: fixture.email } });
  expect(user.passwordHash).toMatch(/^\$(argon2id|scrypt)\$/);
  if (user.passwordHash.startsWith('$argon2id$')) expect(user.passwordHash.split('$')[3]).toBe('m=19456,t=2,p=1');
  expect(results.find(r => r.status === 201)?.body.user).toEqual({ id: user.id, name: fixture.name, email: fixture.email, createdAt: user.createdAt.toISOString() });
  expect(results.find(r => r.status === 409)?.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  await loginAndGetTokens(app, ' READER@EXAMPLE.TEST ');
  await expect(db.user.update({ where: { id: user.id }, data: { email: 'OTHER@EXAMPLE.TEST' } })).rejects.toThrow(/23514|users_email_lower_chk/);
});

it('QA-301/302 T-SEC-06/08/09 verifies HMAC, claims, session cookie and public projections', async () => {
  const login = await session();
  const cookie = cookieOf(login);
  const value = cookie.split('=')[1];
  const row = await db.refreshToken.findFirstOrThrow();
  const config = app.get<Config>(CONFIG);
  expect(row.tokenHash).toBe(createHmac('sha256', config.pepper).update(value).digest('hex'));
  expect(row.tokenHash).not.toBe(value);
  const claims = app.get(JwtService).verify(login.body.accessToken, { ...jwtScope, algorithms: ['HS256'], secret: config.accessSecret });
  expect(claims.exp - claims.iat).toBe(900);
  expect(claims).not.toHaveProperty('email');
  expect(claims).not.toHaveProperty('name');
  const next = await rotate(cookie).expect(200);
  for (const res of [login, next]) {
    const header = res.get('Set-Cookie')![0];
    for (const part of ['rk_refresh=', 'HttpOnly', 'SameSite=Lax', 'Secure', 'Path=/api/v1/auth', 'Max-Age=']) expect(header).toContain(part);
    expect(res.body.expiresIn).toBe(900);
    expect(Object.keys(res.body).sort()).toEqual(['accessToken', 'expiresIn', 'user']);
    expect(res.text).not.toContain(cookieOf(res).split('=')[1]);
  }
  const profile = await me().set(authHeader(next.body.accessToken)).expect(200);
  for (const res of [login, next, profile]) expect(Object.keys(res.body.user).sort()).toEqual(['createdAt', 'email', 'id', 'name']);
});

it('QA-303 T-SEC-07 returns identical generic errors', async () => {
  await createTestUser(app);
  for (const email of [fixture.email, 'absent@example.test']) {
    const res = await api(app).post(endpoint('login')).send({ email, password: 'incorrect password' }).expect(401);
    expect(res.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
  }
});

it('QA-304/305 T-SEC-01/02/03 rejects invalid claims and renews an expired session', async () => {
  const login = await session();
  const jwt = app.get(JwtService);
  const opts = { ...jwtScope, secret: app.get<Config>(CONFIG).accessSecret, expiresIn: 30 };
  const payload = { sub: login.body.user.id, type: 'access' };
  await me().expect(401);
  await me().set('Authorization', 'Basic abc').expect(401);
  for (const token of ['invalid', jwt.sign(payload, { ...opts, algorithm: 'none' }), jwt.sign(payload, { ...opts, expiresIn: -1 }),
    jwt.sign(payload, { ...opts, issuer: 'other' }), jwt.sign(payload, { ...opts, audience: 'other' }),
    jwt.sign(payload, { ...opts, secret: 'different' }), jwt.sign({ ...payload, type: 'other' }, opts)]) {
    const res = await me().set(authHeader(token)).expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  }
  const next = await rotate(cookieOf(login)).expect(200);
  await me().set(authHeader(next.body.accessToken)).expect(200);
  await db.user.delete({ where: { id: payload.sub } });
  await me().set(authHeader(next.body.accessToken)).expect(401);
});

it('QA-306/308 T-SEC-10 commits revocation after concurrent use; other login survives', async () => {
  const original = cookieOf(await session());
  const independent = cookieOf(await loginAndGetTokens(app));
  const pair = await Promise.all([rotate(original), rotate(original)]);
  expect(pair.map(r => r.status).sort()).toEqual([200, 401]);
  const winner = pair.find(r => r.status === 200)!;
  const replay = await rotate(cookieOf(winner)).expect(401);
  expect(replay.body.error.code).toBe('REFRESH_TOKEN_INVALID');
  expect(replay.get('Set-Cookie')![0]).toContain('Max-Age=0');
  await rotate(independent).expect(200);
});

it('QA-306 enforces absolute and idle deadlines, including cookie max age', async () => {
  const cookie = cookieOf(await session());
  const cap = new Date(Date.now() + 90000);
  await db.refreshToken.updateMany({ data: { absoluteExpiresAt: cap } });
  const next = await rotate(cookie).expect(200);
  const maxAge = Number(/Max-Age=(\d+)/.exec(next.get('Set-Cookie')![0])![1]);
  expect(maxAge).toBeGreaterThan(0);
  expect(maxAge).toBeLessThanOrEqual(90);
  const row = await db.refreshToken.findFirstOrThrow({ where: { revokedAt: null } });
  expect(row.expiresAt).toEqual(cap);
  expect(row.absoluteExpiresAt).toEqual(cap);
  for (const field of ['expiresAt', 'absoluteExpiresAt']) {
    await db.refreshToken.update({ where: { id: row.id }, data: { expiresAt: cap, absoluteExpiresAt: cap, [field]: new Date(0) } });
    await rotate(cookieOf(next)).expect(401);
  }
  await rotate('rk_refresh=' + 'a'.repeat(43)).expect(401);
});

it('QA-307 T-SEC-11 logs out idempotently and clears cookie with matching attributes', async () => {
  const cookie = cookieOf(await session());
  const res = await logout(cookie).expect(204);
  const header = res.get('Set-Cookie')![0];
  for (const part of ['Max-Age=0', 'HttpOnly', 'SameSite=Lax', 'Secure', 'Path=/api/v1/auth']) expect(header).toContain(part);
  await rotate(cookie).expect(401);
  await logout(cookie).expect(204);
  await logout('rk_refresh=bad').expect(204);
  await logout().expect(204);
});

it('logs out while capsule creation holds a foreign-key lock on the same user', async () => {
  const loggedIn = await session();
  const userId = loggedIn.body.user.id;
  const cookie = cookieOf(loggedIn);

  await db.$transaction(async tx => {
    // The uncommitted capsule insert holds FOR KEY SHARE on the owner.
    await tx.capsule.create({ data: { ownerId: userId, title: 'Kenangan' } });
    await logout(cookie).timeout({ deadline: 3500 }).expect(204);
  }, { timeout: 8000 });

  await rotate(cookie).expect(401);
}, 15000);

it('sends the expired refresh cookie even when logout returns a retryable 503', async () => {
  const cookie = cookieOf(await session());
  const failure = Object.assign(new Error('Transaction timed out'), { code: 'P2028' });
  const revoke = jest.spyOn(app.get(AuthService), 'logout').mockRejectedValueOnce(failure);

  try {
    const response = await logout(cookie).expect(503).expect('Retry-After', '1');
    expect(cookieOf(response)).toBe('rk_refresh=');
    expect(response.get('Set-Cookie')?.[0]).toContain('Max-Age=0');
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
  } finally {
    revoke.mockRestore();
  }
});

it('T-SEC-13 checks CSRF before reading cookies on both endpoints', async () => {
  for (const route of ['refresh', 'logout']) {
    const cases: Record<string, string>[] = [{ Origin: csrf.Origin }, { ...csrf, Origin: 'https://other.test' },
      { 'X-Requested-With': 'other', Referer: csrf.Origin }, { 'X-Requested-With': 'ruang-kelak', Referer: 'bad' }];
    for (const headers of cases) {
      const res = await api(app).post(endpoint(route)).set(headers).expect(403);
      expect(res.body.error.code).toBe('CSRF_ORIGIN_INVALID');
    }
  }
});

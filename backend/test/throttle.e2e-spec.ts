import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../src/common/prisma.service';

// Import app only after loading the route-specific limits used by decorators.
Object.assign(process.env, { THROTTLE_LOGIN_LIMIT: '5', THROTTLE_REGISTER_LIMIT: '5', LOGIN_FAIL_LIMIT: '1' });

it('T-SEC-15 applies route limits and counts failed logins equally for unknown and registered email', async () => {
  const { api, createTestApp, createTestUser, endpoint, fixture, resetDatabase } = await import('./helpers/app');
  let app: INestApplication | undefined, db: PrismaService | undefined;
  try {
    ({ app, db } = await createTestApp());
    await resetDatabase(db);
    await createTestUser(app);
    for (const email of [fixture.email, 'absent@example.test']) {
      const login = () => api(app!).post(endpoint('login')).send({ email, password: 'wrong password' });
      await login().expect(401);
      const limited = await login().expect(429);
      expect(limited.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(Number(limited.get('Retry-After'))).toBeGreaterThan(0);
    }
    await api(app).post(endpoint('login')).send({ email: 'fifth@example.test', password: 'incorrect' }).expect(401);
    const sixth = await api(app).post(endpoint('login')).send({ email: 'sixth@example.test', password: 'incorrect' }).expect(429);
    expect(Number(sixth.get('Retry-After'))).toBeGreaterThan(0);
    expect(sixth.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    for (let i = 1; i < 5; i++) await api(app).post(endpoint('register')).send({}).expect(400);
    const limited = await api(app).post(endpoint('register')).send({}).expect(429);
    expect(Number(limited.get('Retry-After'))).toBeGreaterThan(0);
  } finally { await app?.close(); await db?.$disconnect(); }
});

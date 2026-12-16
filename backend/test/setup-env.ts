import { randomBytes, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testDatabaseUrl } from './test-database';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testDatabaseUrl().href;
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('hex');
process.env.REFRESH_TOKEN_PEPPER = randomBytes(48).toString('hex');
Object.assign(process.env, {
  JWT_ACCESS_TTL_SECONDS: '900', REFRESH_TOKEN_TTL_DAYS: '7', REFRESH_ABSOLUTE_TTL_DAYS: '30',
  COOKIE_NAME_REFRESH: 'rk_refresh', COOKIE_SAME_SITE: 'lax', COOKIE_SECURE: 'true',
  CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
  MAIL_TRANSPORT: 'test', MAIL_FROM: 'Ruang Kelak <no-reply@ruangkelak.local>', APP_PUBLIC_URL: 'http://localhost:3000',
  NOTIFICATION_MAX_ATTEMPTS: '5', NOTIFICATION_BACKOFF_BASE_MS: '5000',
  INVITE_DAILY_CAPSULE_LIMIT: '30', INVITATION_TTL_DAYS: '7',
  MEDIA_STORAGE_DIR: join(tmpdir(), 'ruang-kelak-media-test-' + randomUUID()),
});
// The dedicated throttling suite sets its own limits before importing AppModule.
for (const key of Object.keys(process.env)) if (key.startsWith('THROTTLE_') || key.startsWith('LOGIN_FAIL_') || key === 'WS_RATE_LIMIT_PER_SEC') delete process.env[key];

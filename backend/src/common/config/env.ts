import 'dotenv/config';
import { resolve } from 'node:path';

export function positive(env: NodeJS.ProcessEnv, key: string, fallback: number) {
  const n = Number(env[key] ?? fallback);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error('Invalid ' + key);
  return n;
}

function secret(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name] ?? '';
  if (value.trim().length < 32 || /change.?me|placeholder|replace.?me|example|^(.)(\1)+$/i.test(value))
    throw new Error('Set a distinct strong ' + name);
  return value;
}

function readMailConfig(env: NodeJS.ProcessEnv, defaultOrigin: string) {
  const transport = env.MAIL_TRANSPORT ?? (env.NODE_ENV === 'test' ? 'test' : 'log');
  if (transport !== 'test' && transport !== 'log' && transport !== 'smtp') throw new Error('Invalid MAIL_TRANSPORT');
  const from = (env.MAIL_FROM ?? 'Ruang Kelak <no-reply@ruangkelak.local>').trim();
  if (!from || /[\r\n\0]/.test(from)) throw new Error('Invalid MAIL_FROM');
  const url = new URL(env.APP_PUBLIC_URL ?? defaultOrigin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid APP_PUBLIC_URL');
  const host = env.SMTP_HOST?.trim() ?? '';
  const setting = env.SMTP_SECURE ?? 'false';
  const port = positive(env, 'SMTP_PORT', 1025);
  const user = env.SMTP_USER || undefined;
  const password = env.SMTP_PASS || undefined;
  if (setting !== 'true' && setting !== 'false') throw new Error('Invalid SMTP_SECURE');
  if (port > 65535) throw new Error('Invalid SMTP_PORT');
  if (transport === 'smtp') {
    if (!host || /[\s/\\@]/.test(host)) throw new Error('Invalid SMTP_HOST');
    if (Boolean(user) !== Boolean(password)) throw new Error('Set both SMTP_USER and SMTP_PASS for authenticated SMTP');
  }
  return { transport, from, appOrigin: url.origin, smtp: { host, port, secure: setting === 'true', user, password } };
}

export function readConfig(env = process.env) {
  const accessSecret = secret(env, 'JWT_ACCESS_SECRET');
  const pepper = secret(env, 'REFRESH_TOKEN_PEPPER');

  if (accessSecret === pepper) throw new Error('Signing and refresh secrets must differ');

  const origins = (env.CORS_ALLOWED_ORIGINS ?? 'http://localhost:3000').split(',').map(s => s.trim());

  for (const origin of origins) {
    const url = new URL(origin);
    if (!['https:', 'http:'].includes(url.protocol) || url.origin !== origin) throw new Error('Invalid CORS origin');
  }

  const sameSite = env.COOKIE_SAME_SITE ?? 'lax';

  if (sameSite !== 'lax' && sameSite !== 'strict' && sameSite !== 'none') throw new Error('Invalid COOKIE_SAME_SITE');

  const secureValue = env.COOKIE_SECURE ?? 'false';

  if (!['true', 'false'].includes(secureValue)) throw new Error('Invalid COOKIE_SECURE');

  const secure = secureValue === 'true';

  if (!secure && (sameSite === 'none' || env.NODE_ENV === 'production')) throw new Error('Secure cookies required');

  const cookieName = env.COOKIE_NAME_REFRESH ?? 'rk_refresh';

  if (!/^[a-zA-Z0-9_-]+$/.test(cookieName)) throw new Error('Invalid cookie name');

  const notificationPollIntervalMs = positive(env, 'NOTIFICATION_POLL_INTERVAL_MS', env.NODE_ENV === 'test' ? 60000 : 10000);
  const notificationMaxAttempts = positive(env, 'NOTIFICATION_MAX_ATTEMPTS', 5);

  if (notificationPollIntervalMs > 2_147_483_647) throw new Error('Invalid NOTIFICATION_POLL_INTERVAL_MS');
  if (notificationMaxAttempts > 2_147_483_647) throw new Error('Invalid NOTIFICATION_MAX_ATTEMPTS');

  const mediaDir = env.MEDIA_STORAGE_DIR ?? '../storage/private';
  if (!mediaDir.trim() || mediaDir.includes('\0')) throw new Error('Invalid MEDIA_STORAGE_DIR');
  
  return {
    mail: readMailConfig(env, origins[0]),
    notificationPollIntervalMs, notificationMaxAttempts,
    notificationBackoffBaseMs: positive(env, 'NOTIFICATION_BACKOFF_BASE_MS', 5000),
    invitationMs: positive(env, 'INVITATION_TTL_DAYS', 7) * 86400000,
    inviteDailyCapsuleLimit: positive(env, 'INVITE_DAILY_CAPSULE_LIMIT', 30),
    mediaStorageDir: resolve(mediaDir), mediaOrphanGraceHours: positive(env, 'MEDIA_ORPHAN_GRACE_HOURS', 24),
    lifecycleReconcileIntervalMs: positive(env, 'LIFECYCLE_RECONCILE_INTERVAL_MS', env.NODE_ENV === 'test' ? 60000 : 30000),
    wsRateLimitPerSec: positive(env, 'WS_RATE_LIMIT_PER_SEC', env.NODE_ENV === 'test' ? 10000 : 60),
    accessSecret, pepper, origins, cookieName, port: positive(env, 'PORT', 4000),
    cookie: { path: '/api/v1/auth', httpOnly: true, sameSite, secure } as const,
    accessTtl: positive(env, 'JWT_ACCESS_TTL_SECONDS', 900),
    refreshMs: positive(env, 'REFRESH_TOKEN_TTL_DAYS', 7) * 86400000,
    absoluteMs: positive(env, 'REFRESH_ABSOLUTE_TTL_DAYS', 30) * 86400000,
  };
}

export const CONFIG = Symbol('runtime config');
export type Config = ReturnType<typeof readConfig>;

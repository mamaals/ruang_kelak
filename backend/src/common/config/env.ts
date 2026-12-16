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
  const mediaDir = env.MEDIA_STORAGE_DIR ?? '../storage/private';
  if (!mediaDir.trim() || mediaDir.includes('\0')) throw new Error('Invalid MEDIA_STORAGE_DIR');
  return {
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

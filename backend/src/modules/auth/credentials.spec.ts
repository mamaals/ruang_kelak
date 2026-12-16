import { normalizeEmail } from '../../common/email';
import { createPasswordHasher, ScryptPasswordHasher } from './password-hasher';
import { readConfig } from '../../common/config/env';
import { randomBytes } from 'node:crypto';

describe('credential policies', () => {
  it('normalizes case and surrounding space', () => expect(normalizeEmail('  User@Example.COM  ')).toBe('user@example.com'));
  it.each(['primary', 'fallback'])('preserves password spaces and salts hashes (%s)', async mode => {
    const hasher = mode === 'primary' ? await createPasswordHasher() : new ScryptPasswordHasher();
    const clear = '   cerita penting';
    const hash = await hasher.hash(clear);
    expect(hash).toMatch(/^\$(argon2id|scrypt)\$/);
    if (hash.startsWith('$argon2id$')) expect(hash.split('$')[3]).toBe('m=19456,t=2,p=1');
    expect(await hasher.hash(clear)).not.toBe(hash);
    expect(await hasher.verify(hash, clear)).toBe(true);
    expect(await hasher.verify(hash, clear.trim())).toBe(false);
    if (mode === 'primary') expect(await hasher.verify(await new ScryptPasswordHasher().hash(clear), clear)).toBe(true);
  });
  const valid = { JWT_ACCESS_SECRET: randomBytes(32).toString('hex'), REFRESH_TOKEN_PEPPER: randomBytes(32).toString('hex') };
  it.each(['JWT_ACCESS_SECRET', 'REFRESH_TOKEN_PEPPER'])('T-SEC-16 rejects invalid %s', key => {
    for (const value of ['', 'short', 'x'.repeat(32), 'replace-me-with-a-very-long-secret-key', undefined])
      expect(() => readConfig({ ...valid, [key]: value })).toThrow();
  });
  it('validates cookie, secret separation, origin and TTL', () => {
    expect(readConfig(valid).cookie.sameSite).toBe('lax');
    for (const data of [{ COOKIE_SAME_SITE: 'other' }, { COOKIE_SAME_SITE: 'none' }, { COOKIE_SECURE: 'yes' },
      { CORS_ALLOWED_ORIGINS: '*' }, { JWT_ACCESS_TTL_SECONDS: '0' }, { REFRESH_TOKEN_PEPPER: valid.JWT_ACCESS_SECRET },
      { NODE_ENV: 'production' }, { COOKIE_NAME_REFRESH: 'bad name' }])
      expect(() => readConfig({ ...valid, ...data })).toThrow();
  });
});

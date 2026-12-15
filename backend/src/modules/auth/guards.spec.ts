import { ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID, randomBytes } from 'node:crypto';
import { readConfig } from '../../common/config/env';
import { CsrfGuard, JwtAuthGuard, jwtScope } from './guards';

const config = readConfig({ JWT_ACCESS_SECRET: randomBytes(32).toString('hex'), REFRESH_TOKEN_PEPPER: randomBytes(32).toString('hex') });
const ctx = (headers: Record<string, string>) => ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as ExecutionContext;
describe('CSRF and bearer guards', () => {
  const csrf = new CsrfGuard(config);
  const header = { 'x-requested-with': 'ruang-kelak' };
  it('requires header and exact origin; Referer is only a fallback', () => {
    for (const h of [header, { ...header, origin: config.origins[0] }, { ...header, referer: config.origins[0] + '/login' }])
      expect(csrf.canActivate(ctx(h))).toBe(true);
    for (const h of [{}, { ...header, origin: 'null' }, { ...header, origin: 'https://other.test', referer: config.origins[0] }])
      expect(() => csrf.canActivate(ctx(h as Record<string, string>))).toThrow();
  });
  it('checks signature, scope, subject, type and expiration', () => {
    const jwt = new JwtService();
    const guard = new JwtAuthGuard(jwt, config);
    const claims = { sub: randomUUID(), type: 'access' };
    const opts = { secret: config.accessSecret, ...jwtScope, expiresIn: 90 };
    const pass = (token: string) => guard.canActivate(ctx({ authorization: 'Bearer ' + token }));
    expect(pass(jwt.sign(claims, opts))).toBe(true);
    for (const token of [jwt.sign({ ...claims, type: 'refresh' }, opts), jwt.sign({ ...claims, sub: 'bad' }, opts),
      jwt.sign(claims, { ...opts, expiresIn: -1 }), jwt.sign(claims, { ...opts, audience: 'other' }),
      jwt.sign(claims, { ...opts, issuer: 'other' }), jwt.sign(claims, { ...opts, secret: randomUUID() }), 'bad'])
      expect(() => pass(token)).toThrow();
    expect(() => guard.canActivate(ctx({}))).toThrow();
  });
});

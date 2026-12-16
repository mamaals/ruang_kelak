import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { CONFIG, Config } from '../../common/config/env';
import { ApiError } from '../../common/errors';

export const jwtScope = { issuer: 'ruang-kelak-api', audience: 'ruang-kelak-web' };
export function verifyAccessToken(jwt: JwtService, config: Config, token: string) {
  try {
    const claims = jwt.verify<{ type?: unknown; exp?: unknown; sub?: unknown }>(token,
      { ...jwtScope, algorithms: ['HS256'], secret: config.accessSecret });
    if (claims.type !== 'access' || typeof claims.exp !== 'number' || typeof claims.sub !== 'string' ||
        !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(claims.sub)) throw new Error();
    return { sub: claims.sub.toLowerCase(), exp: claims.exp };
  } catch { throw new ApiError('UNAUTHORIZED', 'Authentication required', 401); }
}

export type AuthRequest = Request & { userId: string };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, @Inject(CONFIG) private readonly config: Config) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new UnauthorizedException();
    try {
      req.userId = verifyAccessToken(this.jwt, this.config, token).sub;
      return true;
    } catch { throw new UnauthorizedException(); }
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: Config) {}
  canActivate(ctx: ExecutionContext) {
    const headers = ctx.switchToHttp().getRequest<Request>().headers;
    const source = headers.origin ?? headers.referer;
    if (headers['x-requested-with'] === 'ruang-kelak') {
      if (source === undefined) return true;
      try {
        const origin = new URL(source).origin;
        if ((!headers.origin || headers.origin === origin) && this.config.origins.includes(origin)) return true;
      } catch { /* Reject malformed origins. */ }
    }
    throw new ApiError('CSRF_ORIGIN_INVALID', 'Request origin is invalid', 403);
  }
}

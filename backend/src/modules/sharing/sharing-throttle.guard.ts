import { CanActivate, ExecutionContext, Injectable, OnModuleDestroy, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { throttle } from '../../common/config/throttle.constants';
import { ApiError } from '../../common/errors';
import { AuthRequest } from '../auth/guards';

type SharingRoute = 'invite' | 'inviteRespond';
const SHARING_THROTTLE = Symbol('sharing throttle');
const maxEntries = 10000;
export const SharingThrottle = (route: SharingRoute) => SetMetadata(SHARING_THROTTLE, route);

@Injectable()
export class SharingThrottleGuard implements CanActivate, OnModuleDestroy {
  private readonly entries = new Map<string, { count: number; until: number }>();
  private readonly timer = setInterval(() => this.expire(Date.now()), 60000).unref();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const route = this.reflector.get<SharingRoute>(SHARING_THROTTLE, context.getHandler());
    if (!route) return true;
    const { userId } = context.switchToHttp().getRequest<AuthRequest>();
    if (!userId) throw new ApiError('UNAUTHORIZED', 'Authentication required', 401);
    const key = route + ':' + userId;
    const now = Date.now();
    const { limit, ttl } = throttle[route];
    const entry = this.entries.get(key);
    if (entry && entry.until > now) {
      if (entry.count >= limit) this.reject(entry.until - now);
      entry.count++;
    } else {
      this.entries.delete(key);
      if (this.entries.size >= maxEntries) this.expire(now);
      if (this.entries.size >= maxEntries) this.reject(ttl);
      this.entries.set(key, { count: 1, until: now + ttl });
    }
    return true;
  }

  private reject(ms: number): never {
    throw new ApiError('RATE_LIMIT_EXCEEDED', 'Too many requests', 429, undefined, Math.max(1, Math.ceil(ms / 1000)));
  }

  private expire(now: number) {
    for (const [key, entry] of this.entries) if (entry.until <= now) this.entries.delete(key);
  }

  onModuleDestroy() { clearInterval(this.timer); }
}

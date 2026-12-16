import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ApiError } from '../../common/errors';
import { throttle } from '../../common/config/throttle.constants';

export const MAX_TRACKED_EMAILS = 10000;

@Injectable()
export class LoginFailures implements OnModuleDestroy {
  private readonly entries = new Map<string, { count: number; until: number }>();
  private readonly cleanup = setInterval(() => {
    for (const [email, entry] of this.entries) if (entry.until <= Date.now()) this.entries.delete(email);
  }, throttle.failed.ttl).unref();

  check(email: string) {
    const entry = this.entries.get(email);
    if (entry && entry.until > Date.now() && entry.count >= throttle.failed.limit)
      throw new ApiError('RATE_LIMIT_EXCEEDED', 'Too many requests', 429, undefined, Math.max(1, Math.ceil((entry.until - Date.now()) / 1000)));
  }

  fail(email: string) {
    const now = Date.now();
    const entry = this.entries.get(email);
    if (entry && entry.until > now) entry.count++;
    else {
      this.entries.delete(email);
      if (this.entries.size >= MAX_TRACKED_EMAILS) this.makeRoom(now);
      this.entries.set(email, { count: 1, until: now + throttle.failed.ttl });
    }
  }

  private makeRoom(now: number) {
    for (const [key, entry] of this.entries) if (entry.until <= now) this.entries.delete(key);
    while (this.entries.size >= MAX_TRACKED_EMAILS) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }

  clear(email: string) { this.entries.delete(email); }
  onModuleDestroy() { clearInterval(this.cleanup); }
}

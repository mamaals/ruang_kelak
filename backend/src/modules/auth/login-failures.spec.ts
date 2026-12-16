import { throttle } from '../../common/config/throttle.constants';
import { LoginFailures, MAX_TRACKED_EMAILS } from './login-failures';

describe('LoginFailures', () => {
  let failures: LoginFailures;
  beforeEach(() => { jest.useFakeTimers(); failures = new LoginFailures(); });
  afterEach(() => { failures.onModuleDestroy(); jest.useRealTimers(); });

  it('blocks after the limit and never sends Retry-After below 1', () => {
    for (let i = 0; i < throttle.failed.limit; i++) failures.fail('a@example.test');
    expect(() => failures.check('a@example.test')).toThrow(expect.objectContaining({ status: 429, retryAfter: expect.any(Number) }));
    jest.advanceTimersByTime(throttle.failed.ttl - 1);
    let error: { retryAfter?: number } = {};
    try { failures.check('a@example.test'); } catch (e) { error = e as typeof error; }
    expect(error.retryAfter).toBe(1);
  });

  it('clears an email and expires old windows', () => {
    for (let i = 0; i < throttle.failed.limit; i++) failures.fail('a@example.test');
    failures.clear('a@example.test');
    expect(() => failures.check('a@example.test')).not.toThrow();
  });

  it('caps tracked emails, dropping expired entries first and then the oldest', () => {
    const entries = (failures as unknown as { entries: Map<string, unknown> }).entries;
    for (let i = 0; i < MAX_TRACKED_EMAILS + 50; i++) failures.fail(`u${i}@example.test`);
    expect(entries.size).toBe(MAX_TRACKED_EMAILS);
    expect(entries.has('u0@example.test')).toBe(false);
    expect(entries.has(`u${MAX_TRACKED_EMAILS + 49}@example.test`)).toBe(true);
    jest.setSystemTime(Date.now() + throttle.failed.ttl + 1);
    failures.fail('fresh@example.test');
    expect(entries.size).toBe(1);
  });
});

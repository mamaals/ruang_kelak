import { PrismaService } from './prisma.service';
import { CapsuleLockService } from './capsule-lock.service';

const row = { id: 'c1', owner_id: 'u1', title: 'Capsule', status: 'DRAFT', scheduled_seal_at: null, sealed_at: null, unlocked_at: null };

function fixture(rows: unknown[] = [row], fail = false) {
  const tx = { $queryRaw: jest.fn().mockResolvedValue(rows) };
  const db = { $transaction: jest.fn(async (work: (t: typeof tx) => Promise<unknown>) => {
    const result = await work(tx);
    if (fail) throw new Error('commit failed');
    return result;
  }) };
  return { locks: new CapsuleLockService(db as unknown as PrismaService), tx, db };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

describe('CapsuleLockService', () => {
  it('serializes same-capsule work in FIFO order and frees the queue entry', async () => {
    const { locks } = fixture();
    const events: string[] = [];
    let open!: () => void;
    const gate = new Promise<void>(resolve => { open = resolve; });
    const first = locks.withCapsule('c1', async () => { events.push('a:start'); await gate; events.push('a:end'); });
    const second = locks.withCapsule('c1', async () => { events.push('b:start'); events.push('b:end'); });
    await tick(); await tick();
    expect(events).toEqual(['a:start']);
    expect(locks.activeKeys).toBe(1);
    open();
    await Promise.all([first, second]);
    expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
    expect(locks.activeKeys).toBe(0);
  });

  it('lets different capsules run together', async () => {
    const { locks } = fixture();
    let open!: () => void;
    const gate = new Promise<void>(resolve => { open = resolve; });
    const started: string[] = [];
    const a = locks.withCapsule('a', async () => { started.push('a'); await gate; });
    const b = locks.withCapsule('b', async () => { started.push('b'); await gate; });
    await tick(); await tick();
    expect(started.sort()).toEqual(['a', 'b']);
    open();
    await Promise.all([a, b]);
    expect(locks.activeKeys).toBe(0);
  });

  it('hands the locked row to the callback and runs afterCommit only after commit', async () => {
    const { locks, db } = fixture();
    const order: string[] = [];
    db.$transaction.mockImplementationOnce(async (work) => {
      const result = await work({ $queryRaw: jest.fn().mockResolvedValue([row]) });
      order.push('commit');
      return result;
    });
    const value = await locks.withCapsule('c1', async (_tx, ctx) => {
      expect(ctx.capsule).toMatchObject({ id: 'c1', ownerId: 'u1', status: 'DRAFT' });
      ctx.afterCommit(() => { order.push('hook'); });
      order.push('work');
      return 'ok';
    });
    expect(value).toBe('ok');
    expect(order).toEqual(['work', 'commit', 'hook']);
  });

  it('reports a missing capsule as null and skips hooks on rollback', async () => {
    const missing = fixture([]);
    await missing.locks.withCapsule('c1', async (_tx, ctx) => { expect(ctx.capsule).toBeNull(); });
    const failing = fixture([row], true);
    const hook = jest.fn();
    await expect(failing.locks.withCapsule('c1', async (_tx, ctx) => { ctx.afterCommit(hook); }))
      .rejects.toThrow('commit failed');
    expect(hook).not.toHaveBeenCalled();
    expect(failing.locks.activeKeys).toBe(0);
  });

  it('delivers committed hooks in order before admitting another writer for the same UUID', async () => {
    const { locks } = fixture();
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const first = locks.withCapsule('c1', async (_tx, ctx) => {
      ctx.afterCommit(async () => { order.push('hook:start'); await gate; order.push('hook:end'); });
    });
    const next = locks.withCapsule('C1', async () => { order.push('writer'); });
    await tick();
    expect(order).toEqual(['hook:start']);
    release();
    await Promise.all([first, next]);
    expect(order).toEqual(['hook:start', 'hook:end', 'writer']);
  });

  it('keeps running later hooks and later callers when one hook throws', async () => {
    const { locks } = fixture();
    const later = jest.fn();
    await locks.withCapsule('c1', async (_tx, ctx) => {
      ctx.afterCommit(() => { throw new Error('hook failed'); });
      ctx.afterCommit(later);
    });
    expect(later).toHaveBeenCalled();
  });
});

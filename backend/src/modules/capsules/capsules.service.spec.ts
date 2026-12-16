import { CapsuleLockService, LockedCapsule } from '../../common/capsule-lock.service';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeEventsService } from '../collaboration/realtime-events.service';
import { CapsuleAuthzService } from './capsule-authz.service';
import { ListCapsulesQuery } from './capsules.dto';
import * as capsules from './capsules.service';

const now = new Date('2026-01-02T03:04:05Z');
const row = { _count: { members: 0 }, members: [], recipients: [], id: 'c1', ownerId: 'u1', title: 'Judul', status: 'DRAFT' as const, scheduledSealAt: null, sealedAt: null,
  unlockedAt: null, lastSealError: null, createdAt: now, updatedAt: now };
const locked: LockedCapsule = { id: 'c1', ownerId: 'u1', title: 'Judul', status: 'DRAFT', scheduledSealAt: null, sealedAt: null, unlockedAt: null, lastSealError: null };

function fixture(capsule: LockedCapsule | null = locked) {
  const model = { create: jest.fn().mockResolvedValue(row), count: jest.fn().mockResolvedValue(25), findMany: jest.fn().mockResolvedValue([row]),
    findUnique: jest.fn().mockResolvedValue(row), update: jest.fn().mockResolvedValue({ ...row, title: 'Baru' }), delete: jest.fn().mockResolvedValue(row) };
  const tx = { $queryRaw: jest.fn(), activityLog: { create: jest.fn() }, capsule: model, mediaAsset: { updateMany: jest.fn() },
    user: { findUnique: jest.fn().mockResolvedValue({ email: 'reader@example.test' }) },
    capsuleMember: { findUnique: jest.fn().mockResolvedValue(null) },
    invitation: { count: jest.fn().mockResolvedValue(0) } };
  const locks = { withCapsule: jest.fn(async (_id: string, work: (t: unknown, c: unknown) => Promise<unknown>) =>
    work(tx, { capsule, afterCommit: jest.fn() })) };
  const db = { capsule: model, $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx) };
  const service = new capsules.CapsulesService(db as unknown as PrismaService, locks as unknown as CapsuleLockService, new CapsuleAuthzService(), new RealtimeEventsService());
  return { service, model, locks };
}
const query = (over: Partial<ListCapsulesQuery> = {}) => Object.assign(new ListCapsulesQuery(), over);

describe('CapsulesService', () => {
  it('creates a draft for the requesting owner', async () => {
    const { service, model } = fixture();
    const created = await service.create('u1', 'Judul');
    expect(model.create).toHaveBeenCalledWith({ data: { ownerId: 'u1', title: 'Judul' } });
    expect(created).toMatchObject({ id: 'c1', role: 'OWNER', status: 'DRAFT', openingSummary: { kind: 'UNSET', unlockAt: null },
      capabilities: { canRename: true, canDelete: true } });
  });

  it('maps a database check violation to a validation error', async () => {
    const { service, model } = fixture();
    model.create.mockRejectedValue(Object.assign(new Error('violates capsules_title_nonempty_chk'), { code: '23514' }));
    await expect(service.create('u1', 'x')).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
    model.create.mockRejectedValue(new Error('boom'));
    await expect(service.create('u1', 'x')).rejects.toThrow('boom');
  });

  it('rejects creation when the owner referenced by the access token no longer exists', async () => {
    const { service, model } = fixture();
    model.create.mockRejectedValueOnce(Object.assign(new Error('Owner foreign key failed'), { code: 'P2003' }));
    await expect(service.create('u1', 'Kenangan')).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
  });

  it('lists owned capsules with filters, tie-break order and pagination metadata', async () => {
    const { service, model } = fixture();
    model.count.mockResolvedValueOnce(30).mockResolvedValueOnce(0).mockResolvedValueOnce(25);
    const result = await service.list('u1', query({ status: 'SEALED', search: 'ju', sort: 'title:desc', page: 2, limit: 10 }));
    expect(result.counts).toEqual({ all: 30, owned: 30, shared: 0, invitations: 0 });
    expect(model.count).toHaveBeenNthCalledWith(1, { where: { ownerId: 'u1' } });
    expect(model.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ OR: [{ ownerId: 'u1' }, expect.any(Object)] },
        { status: 'SEALED', title: { contains: 'ju', mode: 'insensitive' } }] },
      orderBy: [{ title: 'desc' }, { id: 'asc' }], skip: 10, take: 10,
    }));
    expect(result.pagination).toEqual({ page: 2, limit: 10, total: 25, totalPages: 3, hasNextPage: true, hasPrevPage: true });
    expect(result.items[0]).toMatchObject({ id: 'c1', role: 'OWNER' });
  });

  it('returns zero pages for no match and an empty page beyond the last one', async () => {
    const { service, model } = fixture();
    model.count.mockResolvedValue(0);
    model.findMany.mockResolvedValue([]);
    expect((await service.list('u1', query())).pagination).toEqual({ page: 1, limit: 12, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false });
    model.count.mockResolvedValueOnce(5).mockResolvedValueOnce(0);
    expect((await service.list('u1', query({ page: 4 }))).pagination).toMatchObject({ totalPages: 1, hasNextPage: false, hasPrevPage: true });
  });

  it('counts owned capsules for the shared view and skips the empty page query', async () => {
    const { service, model } = fixture();
    model.count.mockResolvedValueOnce(25).mockResolvedValueOnce(0);
    const result = await service.list('u1', query({ scope: 'shared' }));
    expect(result).toEqual({
      items: [], counts: { all: 25, owned: 25, shared: 0, invitations: 0 },
      pagination: { page: 1, limit: 12, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
    });
    expect(model.count).toHaveBeenCalledTimes(2);
    expect(model.count).toHaveBeenCalledWith({ where: { ownerId: 'u1' } });
    expect(model.findMany).not.toHaveBeenCalled();
  });

  it('hides unrelated and missing capsules on read', async () => {
    const { service, model } = fixture();
    await expect(service.get('u2', 'c1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    model.findUnique.mockResolvedValue(null);
    await expect(service.get('u1', 'c1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('renames inside the capsule lock and rejects non-drafts', async () => {
    const { service, model, locks } = fixture();
    expect((await service.rename('u1', 'c1', 'Baru')).title).toBe('Baru');
    expect(locks.withCapsule).toHaveBeenCalledWith('c1', expect.any(Function));
    expect(model.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'c1' }, data: { title: 'Baru' } }));
    const sealed = fixture({ ...locked, status: 'SEALED' });
    await expect(sealed.service.rename('u1', 'c1', 'Baru')).rejects.toMatchObject({ code: 'CAPSULE_NOT_DRAFT' });
    expect(sealed.model.update).not.toHaveBeenCalled();
    await expect(fixture(null).service.rename('u1', 'c1', 'Baru')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('deletes drafts inside the capsule lock and refuses other states and strangers', async () => {
    const { service, model } = fixture();
    const cleanup = jest.spyOn(capsules, 'onDraftDeleted');
    try {
      await service.deleteDraft('u1', 'c1');
      expect(cleanup).toHaveBeenCalledWith(expect.objectContaining({ capsule: model }), 'c1');
      expect(cleanup.mock.invocationCallOrder[0]).toBeLessThan(model.delete.mock.invocationCallOrder[0]);
      expect(model.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
    } finally { cleanup.mockRestore(); }
    await expect(fixture({ ...locked, status: 'UNLOCKED' }).service.deleteDraft('u1', 'c1')).rejects.toMatchObject({ code: 'CAPSULE_NOT_DRAFT' });
    const stranger = fixture();
    await expect(stranger.service.deleteDraft('u2', 'c1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(stranger.model.delete).not.toHaveBeenCalled();
  });
});

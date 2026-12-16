import { INestApplication } from '@nestjs/common';
import { CapsuleStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/common/prisma.service';
import { api, authHeader, createTestApp, endpoint, fixture, loginAndGetTokens, resetDatabase, root } from './helpers/app';

let app: INestApplication;
let db: PrismaService;
const path = root + '/capsules';

beforeAll(async () => { ({ app, db } = await createTestApp()); });
beforeEach(async () => resetDatabase(db));
afterAll(async () => { await app?.close(); await db?.$disconnect(); });

async function owner(email = fixture.email) {
  const registered = await api(app).post(endpoint('register')).send({ ...fixture, email }).expect(201);
  const session = await loginAndGetTokens(app, email);
  return { id: registered.body.user.id as string, headers: authHeader(session.body.accessToken) };
}

function expectCode(response: { body: { error: unknown } }, statusCode: number, code: string) {
  expect(response.body.error).toMatchObject({ statusCode, code, timestamp: expect.any(String), path: expect.any(String) });
}

function summaryTitles(response: { body: { items: { title: string }[] } }) {
  return response.body.items.map(item => item.title);
}

it('requires authentication on every capsule route', async () => {
  const url = path + '/' + randomUUID();
  const http = api(app);
  const requests = [http.post(path).send({ title: 'Draf baru' }), http.get(path), http.get(url),
    http.patch(url).send({ title: 'Nama baru' }), http.delete(url)];

  for (const request of requests) expectCode(await request.expect(401), 401, 'UNAUTHORIZED');
});

it('creates a trimmed, owner-only draft with unset lifecycle and opening fields', async () => {
  const { headers, id } = await owner();
  const title = '😀'.repeat(120);
  const response = await api(app).post(path).set(headers).send({ title: '  ' + title + '  ' }).expect(201);
  expect(response.body.capsule).toEqual({
    id: expect.any(String), title, role: 'OWNER', status: 'DRAFT', memberCount: 1,
    openingSummary: { kind: 'UNSET', unlockAt: null },
    scheduledSealAt: null, sealedAt: null, unlockedAt: null, lastSealError: null,
    createdAt: expect.any(String), updatedAt: expect.any(String),
    capabilities: { canRename: true, canDelete: true, canManageSharing: true, canEditStory: true, canManageSettings: true, canLeave: false, canViewActivity: true },
  });
  expect(await db.capsule.findUniqueOrThrow({ where: { id: response.body.capsule.id } }))
    .toMatchObject({ ownerId: id, title, status: 'DRAFT' });
});

it('validates create and rename bodies and leaves the existing title intact', async () => {
  const { headers, id } = await owner();
  const original = await db.capsule.create({ data: { ownerId: id, title: 'Awal' } });
  const url = path + '/' + original.id;
  const badBodies = [{}, { title: '' }, { title: ' \n\t ' }, { title: '😀'.repeat(121) },
    { title: 'A\0B' }, { title: 80 }, { title: 'Draf', status: 'DRAFT' }, { title: 'Draf', type: 'personal' }];

  for (const body of badBodies) {
    expectCode(await api(app).post(path).set(headers).send(body).expect(400), 400, 'VALIDATION_ERROR');
    expectCode(await api(app).patch(url).set(headers).send(body).expect(400), 400, 'VALIDATION_ERROR');
  }
  expect(await db.capsule.count()).toBe(1);
  expect((await db.capsule.findUniqueOrThrow({ where: { id: original.id } })).title).toBe('Awal');
  await expect(db.$executeRaw`UPDATE "capsules" SET "title" = ' ' WHERE "id" = ${original.id}::uuid`)
    .rejects.toMatchObject({ meta: expect.objectContaining({ code: '23514' }) });
});

it('returns only discoverable capsules across scopes, statuses and literal title search', async () => {
  const { headers, id } = await owner();
  const other = await owner('other@example.test');
  const capsules = [
    { title: 'Cerita 50%_utuh', status: CapsuleStatus.DRAFT },
    { title: 'Cerita Senja', status: CapsuleStatus.SEALED },
    { title: 'Buka\u0020Cerita', status: CapsuleStatus.UNLOCKED },
  ];
  await db.capsule.createMany({
    data: [...capsules.map(capsule => ({ ...capsule, ownerId: id })), { ownerId: other.id, title: 'Cerita rahasia' }],
  });

  for (const scope of ['all', 'owned']) {
    const response = await api(app).get(path).set(headers).query({ scope }).expect(200);
    expect(summaryTitles(response).sort()).toEqual(capsules.map(capsule => capsule.title).sort());
    expect(response.body.items.every((item: { role: string }) => item.role === 'OWNER')).toBe(true);
    expect(response.body.items[0]).toEqual({
      id: expect.any(String), title: expect.any(String), status: expect.any(String), role: 'OWNER',
      openingSummary: { kind: 'UNSET', unlockAt: null }, createdAt: expect.any(String), updatedAt: expect.any(String), memberCount: 1,
    });
  }
  const shared = await api(app).get(path).set(headers).query({ scope: 'shared', page: 2 }).expect(200);
  expect(shared.body).toEqual({
    items: [], counts: { all: 3, owned: 3, shared: 0, invitations: 0 },
    pagination: { page: 2, limit: 12, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
  });
  for (const { status, title } of capsules) {
    const filtered = await api(app).get(path).set(headers).query({ status, search: 'cERITA' }).expect(200);
    expect(summaryTitles(filtered)).toEqual([title]);
    expect(filtered.body.pagination.total).toBe(1);
    expect(filtered.body.counts).toEqual({ all: 3, owned: 3, shared: 0, invitations: 0 });
  }
  expect(summaryTitles(await api(app).get(path).set(headers).query({ search: '  %_  ' }).expect(200)))
    .toEqual([capsules[0].title]);
  expect(summaryTitles(await api(app).get(path).set(headers).query({ search: 'rahasia' }).expect(200))).toEqual([]);
  const otherResults = await api(app).get(path).set(other.headers).query({ search: 'CERITA' }).expect(200);
  expect(summaryTitles(otherResults)).toEqual(['Cerita rahasia']);
  expect(otherResults.body.counts).toEqual({ all: 1, owned: 1, shared: 0, invitations: 0 });
});

it('supports all sort directions and consistent pagination including out-of-range pages', async () => {
  const { headers, id } = await owner();
  const date = (day: number) => new Date(Date.UTC(2026, 0, day));
  await db.capsule.createMany({ data: [
    { ownerId: id, title: 'A', createdAt: date(2), updatedAt: date(3) },
    { ownerId: id, title: 'B', createdAt: date(3), updatedAt: date(1) },
    { ownerId: id, title: 'C', createdAt: date(1), updatedAt: date(2) },
  ] });
  const orders = {
    'title:asc': ['A', 'B', 'C'],
    'title:desc': ['C', 'B', 'A'],
    'createdAt:asc': ['C', 'A', 'B'],
    'createdAt:desc': ['B', 'A', 'C'],
    'updatedAt:asc': ['B', 'C', 'A'],
    'updatedAt:desc': ['A', 'C', 'B'],
  };
  for (const [sort, titles] of Object.entries(orders)) {
    expect(summaryTitles(await api(app).get(path).set(headers).query({ sort }).expect(200))).toEqual(titles);
  }
  const paged = (page: number) => api(app).get(path).set(headers).query({ sort: 'title:asc', limit: 2, page }).expect(200);
  const first = await paged(1);
  expect(summaryTitles(first)).toEqual(['A', 'B']);
  expect(first.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2, hasNextPage: true, hasPrevPage: false });
  const second = await paged(2);
  expect(summaryTitles(second)).toEqual(['C']);
  expect(second.body.pagination).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2, hasNextPage: false, hasPrevPage: true });
  const page = Number.MAX_SAFE_INTEGER;
  const outOfRange = await paged(page);
  expect(outOfRange.body).toEqual({
    items: [], counts: { all: 3, owned: 3, shared: 0, invitations: 0 },
    pagination: { page, limit: 2, total: 3, totalPages: 2, hasNextPage: false, hasPrevPage: true },
  });
});

it('rejects invalid query parameters and malformed capsule IDs', async () => {
  const { headers } = await owner();
  for (const query of [{ page: '0' }, { page: '1.5' }, { page: 'many' }, { page: '9007199254740992' },
    { limit: '0' }, { limit: '51' }, { sort: 'title' }, { scope: 'team' }, { status: 'OPEN' },
    { search: 'a'.repeat(121) }, { search: 'a\0' }, { unknown: 'x' }, 'scope=all&scope=owned']) {
    expectCode(await api(app).get(path).set(headers).query(query).expect(400), 400, 'VALIDATION_ERROR');
  }

  const url = path + '/malformed';
  const http = api(app);
  for (const request of [http.get(url), http.patch(url).send({ title: 'Baru' }), http.delete(url)]) {
    expectCode(await request.set(headers).expect(400), 400, 'VALIDATION_ERROR');
  }
});

it('returns the same not-found result to unrelated users for existing and missing capsules', async () => {
  const { id } = await owner();
  const { headers } = await owner('other@example.test');
  const created = await db.capsule.create({ data: { ownerId: id, title: 'Draf pribadi' } });
  for (const capsuleId of [created.id, randomUUID()]) {
    const url = path + '/' + capsuleId;
    const http = api(app);
    for (const request of [http.get(url), http.patch(url).send({ title: 'Baru' }), http.delete(url)]) {
      const response = await request.set(headers).expect(404);
      expectCode(response, 404, 'NOT_FOUND');
      expect(response.body.error.message).toBe('Capsule not found');
    }
  }
  expect((await db.capsule.findUniqueOrThrow({ where: { id: created.id } })).title).toBe('Draf pribadi');
});

it('persists a renamed title as plain data and hard-deletes a draft with no response body', async () => {
  const { headers, id } = await owner();
  const created = await db.capsule.create({ data: { ownerId: id, title: 'Draf' } });
  const url = path + '/' + created.id;
  const title = '<script>alert(1)</script>';
  const renamed = await api(app).patch(url).set(headers).send({ title: ' ' + title + ' ' }).expect(200);
  expect(renamed.body.capsule.title).toBe(title);
  expect((await api(app).get(url).set(headers).expect(200)).body.capsule.title).toBe(title);
  expect((await db.capsule.findUniqueOrThrow({ where: { id: created.id } })).title).toBe(title);
  expect((await api(app).delete(url).set(headers).expect(204)).text).toBe('');
  expectCode(await api(app).get(url).set(headers).expect(404), 404, 'NOT_FOUND');
  expect(await db.capsule.findUnique({ where: { id: created.id } })).toBeNull();
});

it('lets the owner read sealed and unlocked capsules while rejecting mutations', async () => {
  const { headers, id } = await owner();
  for (const status of [CapsuleStatus.SEALED, CapsuleStatus.UNLOCKED]) {
    const capsule = await db.capsule.create({ data: { ownerId: id, status, title: 'Kenangan' } });
    const url = path + '/' + capsule.id;
    const response = await api(app).get(url).set(headers).expect(200);
    expect(response.body.capsule).toMatchObject({ status, capabilities: {
      canRename: false, canDelete: false, canManageSettings: false, canManageSharing: false, canEditStory: false, canLeave: false, canViewActivity: true,
    } });
    expectCode(await api(app).patch(url).set(headers).send({ title: 'Baru' }).expect(409), 409, 'CAPSULE_NOT_DRAFT');
    expectCode(await api(app).delete(url).set(headers).expect(409), 409, 'CAPSULE_NOT_DRAFT');
  }
  expect(await db.capsule.count()).toBe(2);
});

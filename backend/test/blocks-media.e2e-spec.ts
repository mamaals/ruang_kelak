import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { CapsuleLockService } from '../src/common/capsule-lock.service';
import { PrismaService } from '../src/common/prisma.service';
import { CapsuleAuthzService } from '../src/modules/capsules/capsule-authz.service';
import { MediaCleanupService } from '../src/modules/media/media-cleanup.service';
import { MediaStorageService } from '../src/modules/media/media-storage.service';
import { api, authHeader, createTestApp, endpoint, fixture, loginAndGetTokens, resetDatabase, root } from './helpers/app';

type Actor = { id: string; headers: ReturnType<typeof authHeader> };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZQAAAAASUVORK5CYII=', 'base64');
const wav = Buffer.alloc(46);
wav.write('RIFF', 0);
wav.writeUInt32LE(38, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(2, 40);
const mp4Signature = Buffer.from('000000146674797069736f6d000000006d703432', 'hex');

let app: INestApplication, db: PrismaService;
const directory = process.env.MEDIA_STORAGE_DIR ?? '';
beforeAll(async () => { ({ app, db } = await createTestApp()); });
beforeEach(async () => resetDatabase(db));
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await app?.close();
  if (directory && relative(tmpdir(), directory) === basename(directory) &&
      basename(directory).startsWith('ruang-kelak-media-test-')) {
    await rm(directory, { recursive: true, force: true });
  }
});

async function actor(email = fixture.email): Promise<Actor> {
  const response = await api(app).post(endpoint('register')).send({ ...fixture, email }).expect(201);
  const loggedIn = await loginAndGetTokens(app, email);
  return { id: response.body.user.id, headers: authHeader(loggedIn.body.accessToken) };
}

const capsulePath = (id: string) => root + '/capsules/' + id;
const blocksPath = (id: string) => capsulePath(id) + '/blocks';
const assetPath = (id: string) => root + '/media/' + id;
const draft = (owner: Actor) => db.capsule.create({ data: { ownerId: owner.id, title: 'Story fixture' } });
const story = (id: string, who: Actor) => api(app).get(blocksPath(id)).set(who.headers);
const post = (id: string, who: Actor, body: object) => api(app).post(blocksPath(id)).set(who.headers).send(body);
const patch = (id: string, block: string, who: Actor, body: object) =>
  api(app).patch(blocksPath(id) + '/' + block).set(who.headers).send(body);
const drop = (id: string, block: string, who: Actor) => api(app).delete(blocksPath(id) + '/' + block).set(who.headers);
const read = (id: string, who: Actor) => api(app).get(assetPath(id)).set(who.headers);
const statusCode = (result: { body: { error: { code: string } } }, code: string) => expect(result.body.error.code).toBe(code);

function upload(id: string, who: Actor, type = 'IMAGE', bytes = png, filename = 'photo.png', contentType = 'image/png') {
  return api(app).post(capsulePath(id) + '/media').set(who.headers).field('mediaType', type)
    .attach('file', bytes, { filename, contentType });
}

it('lists and edits plain text in persisted order and rejects invalid block combinations', async () => {
  const owner = await actor();
  const { id } = await draft(owner);
  expect((await story(id, owner).expect(200)).body).toEqual({ blocks: [] });
  const created = (await post(id, owner, { type: 'TEXT' }).expect(201)).body.block;
  expect(created).toMatchObject({ type: 'TEXT', position: 0, textContent: '', caption: null, media: null, creator: { id: owner.id, name: fixture.name } });
  const text = 'Dear future us,\n<mark>Remember today.</mark> 👩‍💻';
  await patch(id, created.id, owner, { textContent: text }).expect(200);
  const second = (await post(id, owner, { type: 'TEXT', textContent: 'Second memory' }).expect(201)).body.block;
  expect((await story(id, owner).expect(200)).body.blocks).toMatchObject([
    { id: created.id, position: 0, textContent: text }, { id: second.id, position: 1 },
  ]);

  for (const body of [
    { type: 'TEXT', caption: 'invalid' }, { type: 'IMAGE' }, { type: 'TEXT', textContent: 'a\0b' },
    { type: 'TEXT', textContent: 'x\u202ey' }, { type: 'TEXT', textContent: '😀'.repeat(50_001) },
    { type: 'TEXT', textContent: null }, { type: 'TEXT', mediaAssetId: randomUUID() },
  ]) await post(id, owner, body).expect(400);
  const maximum = '😀'.repeat(50_000);
  const saved = await patch(id, created.id, owner, { textContent: maximum }).expect(200);
  expect(saved.body.block.textContent).toBe(maximum);
  await patch(id, created.id, owner, { caption: null }).expect(400);
  await patch(id, created.id, owner, {}).expect(400);
});

it('authorizes uploads before staging and hides private stories from unrelated users', async () => {
  const owner = await actor();
  const outsider = await actor('outsider@example.test');
  const { id } = await draft(owner);
  const storage = app.get(MediaStorageService);
  const staged = jest.spyOn(storage, 'createStagingPath');

  await api(app).get(blocksPath(id)).expect(401);
  await api(app).post(capsulePath(id) + '/media').field('mediaType', 'IMAGE').attach('file', png, 'photo.png').expect(401);
  await story(id, outsider).expect(404);
  await post(id, outsider, { type: 'TEXT' }).expect(404);
  await upload(id, outsider).expect(404);
  await upload('invalid', owner).expect(400);
  await db.capsule.update({ where: { id }, data: { status: 'SEALED' } });
  statusCode(await story(id, owner).expect(403), 'STORY_SEALED');
  statusCode(await upload(id, owner).expect(409), 'CAPSULE_NOT_DRAFT');
  expect(staged).not.toHaveBeenCalled();
  await read(randomUUID(), owner).expect(404);
  await read('not-a-uuid', owner).expect(400);
  await api(app).get(assetPath(randomUUID())).expect(401);
});

it('accepts image, audio and video signatures, attaches each once, and protects upload scope', async () => {
  const owner = await actor();
  const outsider = await actor('stranger@example.test');
  const { id } = await draft(owner);
  const other = await draft(owner);
  const types = [
    { type: 'IMAGE', bytes: png, name: 'memory.png', mime: 'image/png' },
    { type: 'AUDIO', bytes: wav, name: 'memory.wav', mime: 'audio/wav' },
    { type: 'VIDEO', bytes: mp4Signature, name: 'memory.mp4', mime: 'video/mp4' },
  ];
  for (const [position, input] of types.entries()) {
    const { asset } = (await upload(id, owner, input.type, input.bytes, input.name, 'application/octet-stream').expect(201)).body;
    expect(asset).toMatchObject({ capsuleId: id, mediaType: input.type, mimeType: input.mime, sizeBytes: input.bytes.length, status: 'UPLOADED' });
    expect(asset).not.toHaveProperty('storageKey');
    expect(asset).not.toHaveProperty('uploaderId');
    await read(asset.id, owner).expect(200).expect('Content-Type', input.mime);
    await read(asset.id, outsider).expect(404);
    await post(other.id, owner, { type: input.type, mediaAssetId: asset.id }).expect(404);
    await post(id, owner, { type: 'TEXT', mediaAssetId: asset.id }).expect(400);
    await post(id, owner, { type: input.type === 'VIDEO' ? 'AUDIO' : 'VIDEO', mediaAssetId: asset.id }).expect(400);
    const data = { type: input.type, mediaAssetId: asset.id, caption: '  Our memory  ' };
    const attached = await post(id, owner, data).expect(201);
    expect(attached.body.block).toMatchObject({ position, type: input.type, caption: 'Our memory', media: {
      id: asset.id, originalFilename: input.name, url: '/media/' + asset.id,
    } });
    await post(id, owner, data).expect(409);
  }
  expect((await story(id, owner).expect(200)).body.blocks.map((block: { type: string }) => block.type)).toEqual(['IMAGE', 'AUDIO', 'VIDEO']);
});

it('returns exact range bytes, safe headers and CORS metadata', async () => {
  const who = await actor();
  const { id } = await draft(who);
  const { asset } = (await upload(id, who).expect(201)).body;
  await post(id, who, { type: 'IMAGE', mediaAssetId: asset.id }).expect(201);
  const response = await read(asset.id, who).set({ Range: 'bytes=1-3', Origin: 'http://localhost:3000' }).expect(206)
    .expect('Content-Range', 'bytes 1-3/' + png.length).expect('Content-Length', '3')
    .expect('Accept-Ranges', 'bytes').expect('Cache-Control', 'private, no-store')
    .expect('Content-Disposition', 'inline; filename="media.png"').expect('X-Content-Type-Options', 'nosniff');
  expect(response.body).toEqual(png.subarray(1, 4));
  expect(response.get('Access-Control-Expose-Headers')).toContain('Content-Range');
  const ending = await read(asset.id, who).set('Range', 'bytes=-2').expect(206);
  expect(ending.body).toEqual(png.subarray(-2));
  const remainder = await read(asset.id, who).set('Range', 'bytes=5-').expect(206);
  expect(remainder.body).toEqual(png.subarray(5));
  for (const range of ['bytes=9999-', 'bytes=0-1,2-3', 'bytes=4-2', 'bytes=-0']) {
    const invalid = await read(asset.id, who).set('Range', range).expect(416).expect('Content-Range', 'bytes */' + png.length);
    statusCode(invalid, 'RANGE_NOT_SATISFIABLE');
  }
  await api(app).options(assetPath(asset.id)).set({
    Origin: 'http://localhost:3000', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Range',
  }).expect(204).expect('Access-Control-Allow-Headers', /Range/);
});

it('rejects spoofed formats, empty files and oversize input, and removes failed staged uploads', async () => {
  const who = await actor();
  const { id } = await draft(who);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>');
  await upload(id, who, 'IMAGE', svg, 'misnamed.jpg', 'image/jpeg').expect(415);
  await upload(id, who, 'IMAGE', png, 'claimed.svg', 'image/svg+xml').expect(415);
  await upload(id, who, 'IMAGE', Buffer.alloc(0)).expect(400);
  await upload(id, who, 'VIDEO', png).expect(415);
  await upload(id, who, 'INVALID').expect(400);
  const oversized = Buffer.alloc(10 * 1024 * 1024 + 1);
  png.copy(oversized);
  await upload(id, who, 'IMAGE', oversized).expect(413);
  await api(app).post(capsulePath(id) + '/media').set(who.headers).field('mediaType', 'IMAGE')
    .attach('file', png, 'one.png').attach('file', png, 'two.png').expect(400);
  expect(await readdir(join(directory, '.staging'))).toEqual([]);
  expect(await db.mediaAsset.count()).toBe(0);
});

it('serializes concurrent reorder, defers uniqueness, and compacts positions after deletion', async () => {
  const who = await actor();
  const { id } = await draft(who);
  const entries = [];
  for (const textContent of ['one', 'two', 'three', 'four'])
    entries.push((await post(id, who, { type: 'TEXT', textContent }).expect(201)).body.block);
  const reorder = (blockId: string, targetPosition: number) => api(app).post(blocksPath(id) + '/reorder')
    .set(who.headers).send({ blockId, targetPosition });
  const [constraint] = await db.$queryRaw<{ condeferrable: boolean; condeferred: boolean }[]>`
    SELECT condeferrable, condeferred FROM pg_constraint WHERE conname = 'memory_blocks_capsule_position_uq'`;
  expect(constraint).toEqual({ condeferrable: true, condeferred: true });
  await Promise.all([reorder(entries[0].id, 3).expect(200), reorder(entries[2].id, 0).expect(200)]);
  const before = (await story(id, who).expect(200)).body.blocks;
  expect(before.map((entry: { position: number }) => entry.position)).toEqual([0, 1, 2, 3]);
  expect(new Set(before.map((entry: { id: string }) => entry.id))).toEqual(new Set(entries.map(entry => entry.id)));
  await reorder(entries[0].id, 5).expect(400);
  await reorder(randomUUID(), 0).expect(404);
  const deleted = await drop(id, before[1].id, who).expect(200);
  expect(deleted.body.blocks.map((entry: { position: number }) => entry.position)).toEqual([0, 1, 2]);
  statusCode(await patch(id, before[1].id, who, { textContent: 'Late change' }).expect(404), 'BLOCK_NOT_FOUND');
});

it('enforces story lifecycle roles and preserves the original creator during cross-editor edits', async () => {
  const owner = await actor();
  const editor = await actor('editor@example.test');
  const recipient = await actor('recipient@example.test');
  const { id } = await draft(owner);
  const authz = app.get(CapsuleAuthzService);
  const base = authz.resolveRole.bind(authz);
  jest.spyOn(authz, 'resolveRole').mockImplementation((capsule, userId) => {
    if (capsule.id === id && userId === editor.id) return 'COLLABORATOR';
    if (capsule.id === id && userId === recipient.id) return 'RECIPIENT';
    return base(capsule, userId);
  });

  const { block } = (await post(id, owner, { type: 'TEXT', textContent: 'Owner draft' }).expect(201)).body;
  const changed = await patch(id, block.id, editor, { textContent: 'Edited by collaborator' }).expect(200);
  expect(changed.body.block.creator.id).toBe(owner.id);
  const { asset } = (await upload(id, owner).expect(201)).body;
  await read(asset.id, editor).expect(404);
  await post(id, editor, { type: 'IMAGE', mediaAssetId: asset.id }).expect(404);
  const mediaBlock = (await post(id, owner, { type: 'IMAGE', mediaAssetId: asset.id }).expect(201)).body.block;
  await story(id, recipient).expect(404);
  await read(asset.id, recipient).expect(404);
  await post(id, recipient, { type: 'TEXT' }).expect(403);
  const { asset: replacement } = (await upload(id, editor).expect(201)).body;
  const replaced = await patch(id, mediaBlock.id, editor, { mediaAssetId: replacement.id, caption: 'New memory' }).expect(200);
  expect(replaced.body.block).toMatchObject({ creator: { id: owner.id }, caption: 'New memory', media: { id: replacement.id } });
  await read(asset.id, owner).expect(404);
  expect((await db.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } })).status).toBe('ORPHANED');
  await drop(id, block.id, editor).expect(200);
  await patch(id, block.id, owner, { textContent: 'Late edit' }).expect(404);

  await db.capsule.update({ where: { id }, data: { status: 'SEALED' } });
  for (const who of [owner, editor, recipient]) {
    statusCode(await story(id, who).expect(403), 'STORY_SEALED');
    statusCode(await read(replacement.id, who).expect(403), 'STORY_SEALED');
  }
  await db.capsule.update({ where: { id }, data: { status: 'UNLOCKED' } });
  for (const who of [owner, editor, recipient]) {
    await story(id, who).expect(200);
    await read(replacement.id, who).set('Range', 'bytes=0-1').expect(206);
  }
  await patch(id, mediaBlock.id, editor, { caption: 'After unlocking' }).expect(409);
  await drop(id, mediaBlock.id, owner).expect(409);
});

it('commits orphan marks when a seal wins against upload or attachment', async () => {
  const owner = await actor();
  const first = await draft(owner);
  const second = await draft(owner);
  const storage = app.get(MediaStorageService);
  const promote = storage.promote.bind(storage);
  jest.spyOn(storage, 'promote').mockImplementationOnce(async (from, key) => {
    await promote(from, key);
    await app.get(CapsuleLockService).withCapsule(first.id, tx =>
      tx.capsule.update({ where: { id: first.id }, data: { status: 'SEALED' } }));
  });
  statusCode(await upload(first.id, owner).expect(409), 'CAPSULE_NOT_DRAFT');
  expect(await db.mediaAsset.findFirst({ where: { capsuleId: first.id } })).toMatchObject({
    status: 'ORPHANED', orphanedAt: expect.any(Date),
  });

  const { asset } = (await upload(second.id, owner).expect(201)).body;
  await db.capsule.update({ where: { id: second.id }, data: { status: 'SEALED' } });
  statusCode(await post(second.id, owner, { type: 'IMAGE', mediaAssetId: asset.id }).expect(409), 'CAPSULE_NOT_DRAFT');
  expect(await db.mediaAsset.findUnique({ where: { id: asset.id } })).toMatchObject({ status: 'ORPHANED', orphanedAt: expect.any(Date) });
  expect(await db.memoryBlock.count()).toBe(0);
  expect(await readdir(join(directory, '.staging'))).toEqual([]);
});

it('orphans removed blocks and drafts, and sweeps only unreferenced files at 24 hours', async () => {
  const who = await actor();
  const first = await draft(who);
  const second = await draft(who);
  const kept = await draft(who);
  const { asset: removed } = (await upload(first.id, who).expect(201)).body;
  const { asset: detached } = (await upload(second.id, who).expect(201)).body;
  const { asset: retained } = (await upload(kept.id, who).expect(201)).body;
  const { asset: abandoned } = (await upload(kept.id, who).expect(201)).body;

  const { block } = (await post(first.id, who, { type: 'IMAGE', mediaAssetId: removed.id }).expect(201)).body;
  await post(second.id, who, { type: 'IMAGE', mediaAssetId: detached.id }).expect(201);
  await post(kept.id, who, { type: 'IMAGE', mediaAssetId: retained.id }).expect(201);
  await drop(first.id, block.id, who).expect(200);
  await api(app).delete(capsulePath(second.id)).set(who.headers).expect(204);
  const seedTime = new Date('2026-01-01T00:00:00Z');
  await db.mediaAsset.updateMany({ where: { id: { in: [removed.id, detached.id] } }, data: { orphanedAt: seedTime } });
  await db.mediaAsset.updateMany({ where: { id: { in: [abandoned.id, retained.id] } }, data: { createdAt: seedTime } });
  expect(await db.mediaAsset.findUnique({ where: { id: detached.id } })).toMatchObject({ capsuleId: null, status: 'ORPHANED' });
  await read(detached.id, who).expect(404);

  const cleanup = app.get(MediaCleanupService);
  const storage = app.get(MediaStorageService);
  const boundary = new Date(seedTime.getTime() + 24 * 3600000);
  const row = await db.mediaAsset.findUniqueOrThrow({ where: { id: removed.id } });
  expect(await cleanup.sweepOrphans(new Date(boundary.getTime() - 1))).toBe(0);
  await (await storage.openMedia(row.storageKey)).close();
  expect(await cleanup.sweepOrphans(boundary)).toBe(3);
  expect(await cleanup.sweepOrphans(boundary)).toBe(0);
  await expect(storage.openMedia(row.storageKey)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await db.mediaAsset.count({ where: { status: 'DELETED' } })).toBe(3);
  await read(retained.id, who).expect(200);
}, 15_000);

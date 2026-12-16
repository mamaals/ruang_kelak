import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { io, Socket } from 'socket.io-client';
import * as Y from 'yjs';
import { CONFIG, Config } from '../src/common/config/env';
import { PrismaService } from '../src/common/prisma.service';
import { jwtScope } from '../src/modules/auth/guards';
import { LifecycleEventsSeam } from '../src/modules/lifecycle/lifecycle-events.seam';
import { LifecycleSchedulerService } from '../src/modules/lifecycle/lifecycle-scheduler.service';
import { MediaStorageService } from '../src/modules/media/media-storage.service';
import { api, authHeader, createTestApp, resetDatabase, root } from './helpers/app';

let app: INestApplication;
let db: PrismaService;
const jpeg = Buffer.from('ffd8ffdbe00001020304ffd9', 'hex');
const capsules = root + '/capsules';
const hour = 3_600_000;
const later = (hours = 12) => new Date(Date.now() + hours * hour);
const time = (date = later()) => ({ type: 'TIME', unlockAt: date.toISOString() });
const vote = (requiredApprovals = 1) => ({ type: 'APPROVAL', requiredApprovals });
const dependency = (id: string) => ({ type: 'DEPENDENCY', dependencyCapsuleId: id });
const all = (...children: object[]) => ({ type: 'GROUP_AND', children });
const any = (...children: object[]) => ({ type: 'GROUP_OR', children });

beforeAll(async () => { ({ app, db } = await createTestApp()); await app.listen(0, '127.0.0.1'); });
beforeEach(async () => resetDatabase(db));
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  if (!app) return;
  await resetDatabase(db);
  const storage = app.get<Config>(CONFIG).mediaStorageDir;
  await app.close();
  await rm(storage, { force: true, recursive: true });
});

async function actor(name = 'Owner') {
  const user = await db.user.create({ data: { name, email: randomUUID() + '@example.test', passwordHash: 'fixture' } });
  const token = app.get(JwtService).sign({ sub: user.id, type: 'access' }, {
    ...jwtScope, algorithm: 'HS256', secret: app.get<Config>(CONFIG).accessSecret, expiresIn: 900,
  });
  return { ...user, token, headers: authHeader(token) };
}
type Actor = Awaited<ReturnType<typeof actor>>;
type Capsule = { id: string; path: string };
const code = (response: { body: { error: { code: string } } }) => response.body.error.code;

async function capsule(owner: Actor, title: string, withBlock = true): Promise<Capsule> {
  const { body } = await api(app).post(capsules).set(owner.headers).send({ title }).expect(201);
  const id = body.capsule.id as string;
  const created = { id, path: capsules + '/' + id };
  if (withBlock) await block(created, owner);
  return created;
}

async function block(item: Capsule, owner: Actor, text = 'A private memory') {
  const { body } = await api(app).post(item.path + '/blocks').set(owner.headers).send({ type: 'TEXT', textContent: text }).expect(201);
  return body.block as { id: string; textContent: string };
}

const settings = (item: Capsule, viewer: Actor) => api(app).get(item.path + '/settings').set(viewer.headers);
const save = (item: Capsule, owner: Actor, data: object) => api(app).patch(item.path + '/settings').set(owner.headers).send(data);
const seal = (item: Capsule, owner: Actor) => api(app).post(item.path + '/seal').set(owner.headers);
const approve = (item: Capsule, conditionId: string, user: Actor) =>
  api(app).post(item.path + '/conditions/' + conditionId + '/approvals').set(user.headers);
const upload = (item: Capsule, user: Actor, name = 'memory.jpg') => api(app).post(item.path + '/media').set(user.headers)
  .field('mediaType', 'IMAGE').attach('file', jpeg, { filename: name, contentType: 'image/jpeg' });

async function socket(user: Actor) {
  const client = io(await app.getUrl() + '/realtime', {
    auth: { token: user.token }, transports: ['websocket'], autoConnect: false, forceNew: true, reconnection: false,
  });
  await new Promise<void>((resolve, reject) => {
    client.once('connect', resolve);
    client.once('connect_error', reject);
    client.connect();
  });
  return client;
}

function watch(client: Socket, name: string) {
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Expected ' + name)), 2500);
    client.once(name, result => { clearTimeout(timer); resolve(result); });
  });
}

it('validates dates, approval thresholds, early opening and permissions, and projects canonical settings', async () => {
  const owner = await actor();
  const editor = await actor('Editor');
  const outsider = await actor('Outsider');
  const item = await capsule(owner, 'Date and vote', false);
  await db.capsuleMember.create({ data: { capsuleId: item.id, userId: editor.id } });
  await settings(item, outsider).expect(404);
  await save(item, editor, { policy: vote() }).expect(403);
  expect(code(await seal(item, owner).expect(400))).toBe('SEAL_PREREQUISITES_UNMET');
  await seal(item, editor).expect(403);
  await block(item, owner);
  expect(code(await seal(item, owner).expect(400))).toBe('SEAL_PREREQUISITES_UNMET');
  await save(item, owner, { scheduledSealAt: '2030-02-30T10:00:00Z' }).expect(400);
  const scheduledSealAt = later(2).toISOString();
  await save(item, owner, { scheduledSealAt, policy: time(later(1)) }).expect(400);
  const opening = time();
  await save(item, owner, { scheduledSealAt, policy: opening }).expect(200);
  const list = await api(app).get(capsules).set(owner.headers).expect(200);
  expect(list.body.items[0].openingSummary).toEqual({ kind: 'TIME', unlockAt: opening.unlockAt });
  await save(item, owner, { policy: vote(3) }).expect(200);
  expect(code(await seal(item, owner).expect(400))).toBe('SEAL_PREREQUISITES_UNMET');
  const policy = any(opening, vote());
  expect(code(await save(item, owner, { policy }).expect(400))).toBe('EARLY_OPENING_CONFIRMATION_REQUIRED');
  const { body } = await save(item, owner, { scheduledSealAt: null, policy, confirmEarlyOpening: true }).expect(200);
  expect(body).toMatchObject({ scheduledSealAt: null, policy, hasEarlyOpeningRisk: true, prerequisites: { readyToSeal: true } });
  const detail = await api(app).get(item.path).set(owner.headers).expect(200);
  expect(detail.body.capsule).toMatchObject({ lastSealError: null, openingSummary: { kind: 'CONDITIONAL', unlockAt: opening.unlockAt } });
  const condition = body.progress.children[1].id as string;
  expect(code(await approve(item, condition, owner).expect(409))).toBe('CAPSULE_NOT_SEALED');
  await save(item, owner, { policy: null }).expect(200);
  expect((await settings(item, owner)).body).toMatchObject({ policy: null, prerequisites: { hasPolicy: false } });
});

it('serializes edits and uploads against sealing and does not broadcast or persist post-seal edits', async () => {
  const owner = await actor();
  const item = await capsule(owner, 'Seal race', false);
  const text = await block(item, owner);
  const ready = (await upload(item, owner, 'attached.jpg').expect(201)).body.asset;
  await api(app).post(item.path + '/blocks').set(owner.headers)
    .send({ type: 'IMAGE', mediaAssetId: ready.id }).expect(201);
  const unlinked = (await upload(item, owner, 'unlinked.jpg').expect(201)).body.asset;
  const config = app.get<Config>(CONFIG);
  const storage = app.get(MediaStorageService);
  const promote = storage.promote.bind(storage);
  let start!: () => void;
  let resume!: () => void;
  const staged = new Promise<void>(resolve => { start = resolve; });
  const resumeUpload = new Promise<void>(resolve => { resume = resolve; });
  jest.spyOn(storage, 'promote').mockImplementationOnce(async (...args) => { start(); await resumeUpload; await promote(...args); });
  await save(item, owner, { policy: time() }).expect(200);
  const client = await socket(owner);
  try {
    const joined = await client.timeout(2500).emitWithAck('capsule:join', { capsuleId: item.id });
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('content');
    Y.applyUpdate(ydoc, joined.documents[0].state);
    const vector = Y.encodeStateVector(ydoc);
    ytext.insert(ytext.length, ' plus live edit');
    const delta = Y.encodeStateAsUpdate(ydoc, vector);
    ydoc.destroy();
    const uploading = upload(item, owner, 'late.jpg').then(response => response);
    await staged;
    const sawSeal = watch(client, 'capsule:sealed');
    const [sealed, restEdit, wsEdit] = await Promise.all([
      seal(item, owner).expect(200),
      api(app).patch(item.path + '/blocks/' + text.id).set(owner.headers).send({ textContent: 'REST race' }),
      client.timeout(2500).emitWithAck('yjs:update', { capsuleId: item.id, blockId: text.id, update: delta }),
    ]);
    expect(sealed.body.status).toBe('SEALED');
    expect(await sawSeal).toMatchObject({ capsuleId: item.id });
    expect([200, 409]).toContain(restEdit.status);
    if (!wsEdit.ok) expect(wsEdit.error).toMatchObject({ code: 'CAPSULE_NOT_DRAFT', statusCode: 409 });
    resume();
    expect(code(await uploading)).toBe('CAPSULE_NOT_DRAFT');
    const late = await db.mediaAsset.findFirstOrThrow({ where: { capsuleId: item.id, originalFilename: 'late.jpg' } });
    expect(late).toMatchObject({ status: 'ORPHANED', orphanedAt: expect.any(Date) });
    await expect(import('node:fs/promises').then(fs => fs.stat(join(config.mediaStorageDir, late.storageKey)))).resolves.toBeDefined();
    await api(app).post(item.path + '/blocks').set(owner.headers).send({ type: 'IMAGE', mediaAssetId: unlinked.id }).expect(409);
    expect((await db.mediaAsset.findUniqueOrThrow({ where: { id: unlinked.id } })).status).toBe('ORPHANED');
    const persisted = await db.memoryBlock.findUniqueOrThrow({ where: { id: text.id } });
    const document = await db.documentState.findUniqueOrThrow({ where: { blockId: text.id } });
    expect(document.revision).toBe(Number(restEdit.status === 200) + Number(wsEdit.ok));
    const stored = new Y.Doc();
    Y.applyUpdate(stored, document.yjsState);
    expect(stored.getText('content').toString()).toBe(persisted.textContent);
    stored.destroy();
    expect(code(await api(app).get(item.path + '/blocks').set(owner.headers).expect(403))).toBe('STORY_SEALED');
    expect(code(await api(app).get(root + '/media/' + ready.id).set(owner.headers).expect(403))).toBe('STORY_SEALED');
    expect(await client.timeout(2500).emitWithAck('yjs:sync', { capsuleId: item.id, blockId: text.id }))
      .toMatchObject({ ok: false, error: { code: 'STORY_SEALED' } });
    expect(await client.timeout(2500).emitWithAck('capsule:join', { capsuleId: item.id })).toMatchObject({ documents: [] });
    await save(item, owner, { policy: null }).expect(409);
  } finally { resume?.(); client.disconnect(); }
}, 15000);

it('recovers missed schedules and openings once, records failures, and clears them when the draft is fixed', async () => {
  const owner = await actor();
  const valid = await capsule(owner, 'Scheduled');
  const broken = await capsule(owner, 'Missing block', false);
  const missing = await capsule(owner, 'Missing policy');
  const scheduled = later(1);
  const opening = later(2);
  for (const item of [valid, broken]) await save(item, owner, { scheduledSealAt: scheduled.toISOString(), policy: time(opening) }).expect(200);
  await save(missing, owner, { scheduledSealAt: scheduled.toISOString() }).expect(200);
  const scheduler = app.get(LifecycleSchedulerService);
  const seam = app.get(LifecycleEventsSeam);
  const sealed = jest.spyOn(seam, 'onSealed');
  const unlocked = jest.spyOn(seam, 'onUnlocked');

  const collaborator = await actor('Race collaborator');
  const recipient = await actor('Race recipient');
  await db.capsuleMember.create({ data: { capsuleId: valid.id, userId: collaborator.id } });
  await db.capsuleRecipient.create({ data: {
    capsuleId: valid.id, userId: recipient.id, recipientEmail: recipient.email, grantedById: owner.id,
  } });

  const sealedAt = later(3);
  await Promise.all([scheduler.reconcile(sealedAt), seal(valid, owner)]);
  const after = await db.capsule.findUniqueOrThrow({ where: { id: valid.id } });
  expect(after.status).toBe('UNLOCKED');
  expect(after.unlockedAt).toEqual(sealedAt);
  expect(sealed.mock.calls.filter(([, event]) => event.capsuleId === valid.id)).toHaveLength(1);
  expect(unlocked.mock.calls.filter(([, event]) => event.capsuleId === valid.id)).toHaveLength(1);
  await seal(valid, owner).expect(409);

  const failure = (await settings(broken, owner).expect(200)).body.lastSealError;
  expect(failure).toMatch(/memory block/i);
  expect((await settings(missing, owner).expect(200)).body.lastSealError).toMatch(/opening policy/i);
  await block(broken, owner);
  expect((await settings(broken, owner)).body.lastSealError).toBeNull();
  await save(missing, owner, { policy: time(opening) }).expect(200);
  expect((await settings(missing, owner)).body.lastSealError).toBeNull();
  await scheduler.reconcile(sealedAt);
  expect(await db.capsule.count({ where: { status: 'UNLOCKED' } })).toBe(3);
  await scheduler.reconcile(later(4));
  expect(unlocked).toHaveBeenCalledTimes(3);
  const transitions = ['CAPSULE_SEALED', 'CAPSULE_UNLOCKED'] as const;
  const activity = await db.activityLog.findMany({
    where: { capsuleId: valid.id, action: { in: [...transitions] } }, select: { action: true },
  });
  expect(activity.map(row => row.action).sort()).toEqual([...transitions]);
  const notifications = await db.notification.findMany({
    where: { capsuleId: valid.id, eventType: { in: [...transitions] } },
    select: { eventType: true, recipientUserId: true, recipientEmail: true },
  });
  expect(notifications).toHaveLength(6);
  expect(notifications).toEqual(expect.arrayContaining(transitions.flatMap(eventType =>
    [owner, collaborator, recipient].map(user => ({ eventType, recipientUserId: user.id, recipientEmail: user.email })))));
  await api(app).post(valid.path + '/blocks').set(owner.headers).send({ type: 'TEXT', textContent: 'Too late' }).expect(409);
});

it('freezes electorate, rejects ineligible voters, and emits vote and open events exactly once', async () => {
  const owner = await actor();
  const collaborator = await actor('Editor');
  const former = await actor('Former');
  const recipient = await actor('Recipient');
  const item = await capsule(owner, 'Group opening');
  await db.capsuleMember.createMany({ data: [
    { capsuleId: item.id, userId: collaborator.id }, { capsuleId: item.id, userId: former.id, status: 'REMOVED' },
  ] });
  await db.capsuleRecipient.create({
    data: { capsuleId: item.id, userId: recipient.id, recipientEmail: recipient.email, grantedById: owner.id },
  });
  const { body } = await save(item, owner, { policy: vote(2) }).expect(200);
  const conditionId = body.progress.id as string;
  await seal(item, owner).expect(200);
  const frozen = await db.unlockCondition.findUniqueOrThrow({ where: { id: conditionId } });
  expect(frozen.electorateSnapshot).toEqual([owner.id, collaborator.id].sort());
  await approve(item, conditionId, recipient).expect(403);
  await approve(item, conditionId, former).expect(404);
  const monitor = await socket(collaborator);
  try {
    await monitor.timeout(2500).emitWithAck('capsule:join', { capsuleId: item.id });
    const approvalEvent = watch(monitor, 'approval:recorded');
    const votes = await Promise.all([approve(item, conditionId, owner).expect(200), approve(item, conditionId, owner).expect(200)]);
    expect(await approvalEvent).toMatchObject({ capsuleId: item.id, conditionId });
    expect(votes.map(response => response.body.alreadyApproved).sort()).toEqual([false, true]);
    expect(await db.approval.count({ where: { conditionId } })).toBe(1);
    expect((await settings(item, collaborator)).body.progress).toMatchObject({ approvals: 1, eligible: true, alreadyApproved: false });
    expect((await settings(item, recipient)).body.progress).toMatchObject({ approvals: 1, eligible: false });
    const opened = watch(monitor, 'capsule:unlocked');
    const final = await Promise.all([approve(item, conditionId, collaborator), approve(item, conditionId, collaborator)]);
    expect(final.map(response => response.status).sort()).toEqual([200, 409]);
    expect(await opened).toMatchObject({ capsuleId: item.id });
    expect(await db.approval.count({ where: { conditionId } })).toBe(2);
    await api(app).get(item.path + '/blocks').set(recipient.headers).expect(200);
  } finally { monitor.disconnect(); }
}, 12000);

it('blocks self, transitive and parallel cycles and protects referenced drafts and private dependency metadata', async () => {
  const owner = await actor();
  const viewer = await actor('Viewer');
  const a = await capsule(owner, 'Chain A');
  const b = await capsule(owner, 'Chain B');
  const c = await capsule(owner, 'Hidden dependent target');
  const foreign = await capsule(viewer, 'Undiscoverable target');
  await save(a, owner, { policy: dependency(foreign.id) }).expect(404);
  const candidates = await api(app).get(a.path + '/dependency-candidates').set(owner.headers).expect(200);
  expect(candidates.body.candidates.map((item: Capsule) => item.id).sort()).toEqual([b.id, c.id].sort());
  expect(code(await save(a, owner, { policy: dependency(a.id.toUpperCase()) }).expect(409))).toBe('CYCLE_DETECTED');

  const parallel = await Promise.all([save(a, owner, { policy: dependency(b.id) }), save(b, owner, { policy: dependency(a.id) })]);
  expect(parallel.map(result => result.status).sort()).toEqual([200, 409]);
  expect(code(parallel.find(result => result.status === 409)!)).toBe('CYCLE_DETECTED');
  await save(b, owner, { policy: dependency(c.id) }).expect(200);
  await save(a, owner, { policy: dependency(b.id) }).expect(200);
  expect(code(await save(c, owner, { policy: dependency(a.id) }).expect(409))).toBe('CYCLE_DETECTED');
  expect(code(await api(app).delete(c.path).set(owner.headers).expect(409))).toBe('CAPSULE_REFERENCED_AS_DEPENDENCY');
  await api(app).get(c.path + '/blocks').set(owner.headers).expect(200);

  await db.capsuleMember.create({ data: { capsuleId: b.id, userId: viewer.id } });
  const progress = await settings(b, viewer).expect(200);
  expect(progress.body.progress).toMatchObject({ satisfied: false, dependencyStatus: 'LOCKED' });
  expect(progress.text).not.toContain(c.id);
  expect(progress.text).not.toContain('Hidden dependent target');
  expect((await settings(b, owner)).body.progress.dependencyTitle).toBe('Hidden dependent target');
  await save(c, owner, { policy: vote() }).expect(200);
  await seal(a, owner).expect(200);
  await seal(b, owner).expect(200);
  await seal(c, owner).expect(200);
  const cVote = (await settings(c, owner)).body.progress.id;
  await approve(c, cVote, owner).expect(200);
  expect(await db.capsule.count({ where: { id: { in: [a.id, b.id, c.id] }, status: 'UNLOCKED' } })).toBe(3);
  expect((await settings(b, viewer)).body.progress).toMatchObject({ satisfied: true, dependencyStatus: 'UNLOCKED' });
}, 12000);

it('checks all branches and can open immediately when sealing after a dependency is already unlocked', async () => {
  const owner = await actor();
  const source = await capsule(owner, 'Already unlocked');
  const gated = await capsule(owner, 'Still needs approval');
  const immediate = await capsule(owner, 'Immediate OR opening');
  const approval = (await save(source, owner, { policy: vote() }).expect(200)).body.progress.id;
  await seal(source, owner).expect(200);
  await approve(source, approval, owner).expect(200);
  await save(gated, owner, { policy: all(dependency(source.id), vote()) }).expect(200);
  await save(immediate, owner, {
    policy: any(dependency(source.id), time()), confirmEarlyOpening: true,
  }).expect(200);
  expect((await seal(gated, owner).expect(200)).body.status).toBe('SEALED');
  expect((await seal(immediate, owner).expect(200)).body.status).toBe('UNLOCKED');
});

it('removes refresh tokens at the retention boundary while keeping recent and usable tokens', async () => {
  const owner = await actor();
  const now = new Date();
  const old = new Date(now.getTime() - 7 * 24 * hour);
  const recent = new Date(old.getTime() + 1);
  const revoked = await db.refreshToken.create({ data: {
    userId: owner.id, familyId: randomUUID(), tokenHash: 'revoked', expiresAt: later(), absoluteExpiresAt: later(24), revokedAt: old,
  } });
  const expired = await db.refreshToken.create({ data: {
    userId: owner.id, familyId: randomUUID(), tokenHash: 'expired', expiresAt: old, absoluteExpiresAt: old,
  } });
  const kept = await db.refreshToken.create({ data: {
    userId: owner.id, familyId: randomUUID(), tokenHash: 'recent', expiresAt: recent, absoluteExpiresAt: later(24), revokedAt: recent,
  } });
  const valid = await db.refreshToken.create({ data: {
    userId: owner.id, familyId: randomUUID(), tokenHash: 'valid', expiresAt: later(), absoluteExpiresAt: later(24),
  } });
  expect(await app.get(LifecycleSchedulerService).cleanupExpiredRefreshTokens(now)).toEqual({ count: 2 });
  const tokens = await db.refreshToken.findMany({ select: { id: true } });
  expect(tokens.map(row => row.id).sort()).toEqual([kept.id, valid.id].sort());
  expect(tokens.some(row => [expired.id, revoked.id].includes(row.id))).toBe(false);
});

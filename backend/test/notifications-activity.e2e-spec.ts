import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ActivityAction } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import * as Y from 'yjs';
import { CONFIG, type Config } from '../src/common/config/env';
import { PrismaService } from '../src/common/prisma.service';
import { jwtScope } from '../src/modules/auth/guards';
import { LifecycleEventsSeam } from '../src/modules/lifecycle/lifecycle-events.seam';
import { LifecycleSchedulerService } from '../src/modules/lifecycle/lifecycle-scheduler.service';
import { MailTransport, MemoryMailTransport } from '../src/modules/notifications/mail-transport';
import { NotificationWorkerService } from '../src/modules/notifications/notification-worker.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { api, authHeader, createTestApp, resetDatabase, root } from './helpers/app';

let app: INestApplication;
let db: PrismaService;
let mail: MemoryMailTransport;
const capsules = root + '/capsules';
const invitations = root + '/invitations';
const hour = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * hour);
const time = (date: Date) => ({ type: 'TIME', unlockAt: date.toISOString() });
const clockVote = (date: Date) => ({ type: 'GROUP_AND', children: [time(date), { type: 'APPROVAL', requiredApprovals: 2 }] });

beforeAll(async () => {
  ({ app, db } = await createTestApp());
  mail = app.get(MailTransport);
  await app.listen(0, '127.0.0.1');
});
beforeEach(async () => { await resetDatabase(db); mail.clear(); });
afterEach(() => jest.restoreAllMocks());
afterAll(async () => { if (app) { await resetDatabase(db); await app.close(); } });

async function actor(name = 'Owner') {
  const user = await db.user.create({ data: { name, email: randomUUID() + '@example.test', passwordHash: 'test-fixture' } });
  const token = app.get(JwtService).sign({ sub: user.id, type: 'access' }, { ...jwtScope,
    algorithm: 'HS256', secret: app.get<Config>(CONFIG).accessSecret, expiresIn: 900 });
  return { id: user.id, name, email: user.email, headers: authHeader(token), token };
}
type Actor = Awaited<ReturnType<typeof actor>>;
type Capsule = { id: string; path: string };
const code = (response: { body: { error: { code: string } } }) => response.body.error.code;

async function create(owner: Actor, title = 'The graduation story'): Promise<Capsule> {
  const { body } = await api(app).post(capsules).set(owner.headers).send({ title }).expect(201);
  return { id: body.capsule.id, path: capsules + '/' + body.capsule.id };
}

async function add(item: Capsule, owner: Actor, textContent = 'Private memory text') {
  const { body } = await api(app).post(item.path + '/blocks').set(owner.headers).send({ type: 'TEXT', textContent }).expect(201);
  return body.block.id as string;
}

const settings = (item: Capsule, owner: Actor, policy: object, scheduledSealAt?: Date) =>
  api(app).patch(item.path + '/settings').set(owner.headers).send({ policy, scheduledSealAt }).expect(200);
const seal = (item: Capsule, owner: Actor) => api(app).post(item.path + '/seal').set(owner.headers);
const approve = (item: Capsule, user: Actor, conditionId: string) =>
  api(app).post(item.path + '/conditions/' + conditionId + '/approvals').set(user.headers);
const invite = (item: Capsule, owner: Actor, email: string) =>
  api(app).post(item.path + '/invitations').set(owner.headers).send({ email });
const respond = (id: string, user: Actor, action: 'accept' | 'decline') =>
  api(app).post(invitations + '/' + id + '/' + action).set(user.headers).expect(200);
const grant = (item: Capsule, owner: Actor, email: string) =>
  api(app).post(item.path + '/recipients').set(owner.headers).send({ email }).expect(201);
const activity = (item: Capsule, user: Actor, query = '') =>
  api(app).get(item.path + '/activity' + query).set(user.headers);

async function socket(user: Actor) {
  const client = io(await app.getUrl() + '/realtime', { auth: { token: user.token }, transports: ['websocket'],
    autoConnect: false, forceNew: true, reconnection: false });
  await new Promise<void>((resolve, reject) => { client.once('connect', resolve); client.once('connect_error', reject); client.connect(); });
  return client;
}

function watch(client: Socket, name: string) {
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missing ' + name)), 2500);
    client.once(name, value => { clearTimeout(timer); resolve(value); });
  });
}

it('rolls back business rows, activity and outbox together across invitation, seal and approval-driven opening', async () => {
  const owner = await actor();
  const item = await create(owner, '<Graduation & friends>');
  await add(item, owner);
  const notifications = app.get(NotificationsService);
  const realInvite = notifications.invitation.bind(notifications);
  jest.spyOn(notifications, 'invitation').mockImplementationOnce(async (...args) => {
    await realInvite(...args);
    throw new Error('Rollback fixture');
  });
  await invite(item, owner, 'failed@example.test').expect(500);
  expect(await db.invitation.count()).toBe(0);
  expect(await db.notification.count()).toBe(0);
  expect(await db.activityLog.count({ where: { action: 'INVITATION_SENT' } })).toBe(0);

  const accepted = await invite(item, owner, 'reader@example.test').expect(201);
  const id = accepted.body.invitation.id as string;
  await db.$transaction(tx => notifications.invitation(tx, id));
  const job = await db.notification.findUniqueOrThrow({ where: { idempotencyKey: 'invitation:' + id + ':sent' } });
  expect(job).toMatchObject({ recipientEmail: 'reader@example.test', recipientUserId: null, eventType: 'INVITATION_SENT',
    payload: { capsuleId: item.id, capsuleTitle: '<Graduation & friends>', workspacePath: '/workspace' } });
  expect(Object.keys(job.payload as object).sort()).toEqual(['capsuleId', 'capsuleTitle', 'inviterName', 'role', 'workspacePath']);
  expect(await db.notification.count()).toBe(1);

  const response = await settings(item, owner, { type: 'APPROVAL', requiredApprovals: 1 });
  const condition = response.body.progress.id as string;
  const lifecycle = app.get(LifecycleEventsSeam);
  const realSealed = lifecycle.onSealed.bind(lifecycle);
  jest.spyOn(lifecycle, 'onSealed').mockImplementationOnce(async (...args) => {
    await realSealed(...args);
    throw new Error('Rollback fixture');
  });
  await seal(item, owner).expect(500);
  expect((await db.capsule.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('DRAFT');
  expect(await db.activityLog.count({ where: { action: 'CAPSULE_SEALED' } })).toBe(0);
  expect(await db.notification.count({ where: { eventType: 'CAPSULE_SEALED' } })).toBe(0);
  await seal(item, owner).expect(200);
  await seal(item, owner).expect(409);
  expect(await db.notification.count({ where: { eventType: 'CAPSULE_SEALED' } })).toBe(1);

  const realUnlocked = lifecycle.onUnlocked.bind(lifecycle);
  jest.spyOn(lifecycle, 'onUnlocked').mockImplementationOnce(async (...args) => {
    await realUnlocked(...args);
    throw new Error('Rollback fixture');
  });
  await approve(item, owner, condition).expect(500);
  expect(await db.approval.count()).toBe(0);
  expect(await db.activityLog.count({ where: { action: { in: ['APPROVAL_RECORDED', 'CAPSULE_UNLOCKED'] } } })).toBe(0);
  expect(await db.notification.count({ where: { eventType: 'CAPSULE_UNLOCKED' } })).toBe(0);
  expect((await db.capsule.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('SEALED');
  expect((await approve(item, owner, condition).expect(200)).body.unlocked).toBe(true);
  expect(await db.notification.count({ where: { eventType: 'CAPSULE_UNLOCKED' } })).toBe(1);
  expect(await db.activityLog.count({ where: { action: 'APPROVAL_RECORDED' } })).toBe(1);
});

it('queues each eligible address once for scheduled sealing and opening and keeps delivery retries independent', async () => {
  const owner = await actor('Owner <b>');
  const collaborator = await actor('Editor');
  const former = await actor('Former');
  const excluded = await actor('Removed');
  const item = await create(owner, 'Story <b> & <script>');
  await add(item, owner, 'Do not deliver this private text');
  await db.capsuleMember.createMany({ data: [
    { capsuleId: item.id, userId: collaborator.id }, { capsuleId: item.id, userId: former.id, status: 'LEFT' },
    { capsuleId: item.id, userId: excluded.id, status: 'REMOVED' },
  ] });
  const guest = 'recipient@example.test';
  await grant(item, owner, collaborator.email);
  await grant(item, owner, guest);
  const revoked = await grant(item, owner, 'revoked@example.test');
  await api(app).delete(item.path + '/recipients/' + revoked.body.recipient.id).set(owner.headers).expect(204);
  await settings(item, owner, time(later(2)), later(1));

  const scheduler = app.get(LifecycleSchedulerService);
  const now = later(3);
  await Promise.all([scheduler.reconcile(now), scheduler.reconcile(now)]);
  expect((await db.capsule.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('UNLOCKED');
  const expected = [owner.email, collaborator.email, guest].sort();
  const jobs = await db.notification.findMany({ where: { capsuleId: item.id } });
  for (const eventType of ['CAPSULE_SEALED', 'CAPSULE_UNLOCKED']) {
    expect(jobs.filter(job => job.eventType === eventType).map(job => job.recipientEmail).sort()).toEqual(expected);
  }
  expect(jobs.every(job => !job.idempotencyKey.includes('@'))).toBe(true);
  const logs = await db.activityLog.findMany({ where: { action: { in: ['CAPSULE_SEALED', 'CAPSULE_UNLOCKED'] } } });
  expect(logs.map(row => [row.action, row.actorType, row.actorUserId])).toEqual(
    expect.arrayContaining([['CAPSULE_SEALED', 'SYSTEM', null], ['CAPSULE_UNLOCKED', 'SYSTEM', null]]));
  expect(logs).toHaveLength(2);

  const worker = app.get(NotificationWorkerService);
  const target = jobs[0];
  await db.notification.updateMany({ where: { id: { not: target.id } }, data: { nextRetryAt: later(10) } });
  mail.failNext(2);
  const claim = await Promise.all([worker.processDue(now), worker.processDue(now)]);
  expect(claim.sort()).toEqual([0, 1]);
  const first = await db.notification.findUniqueOrThrow({ where: { id: target.id } });
  expect(first).toMatchObject({ status: 'FAILED', attempts: 1, lastError: 'Mail delivery failed' });
  expect(+first.nextRetryAt - +now).toBe(5000);
  expect(await worker.processDue(now)).toBe(0);
  expect(await worker.processDue(first.nextRetryAt)).toBe(1);
  const second = await db.notification.findUniqueOrThrow({ where: { id: target.id } });
  expect(second).toMatchObject({ status: 'FAILED', attempts: 2 });
  expect(+second.nextRetryAt - +first.nextRetryAt).toBe(10_000);
  expect(await worker.processDue(second.nextRetryAt)).toBe(1);
  expect(await worker.processDue(second.nextRetryAt)).toBe(0);
  expect(await db.notification.findUnique({ where: { id: target.id } })).toMatchObject({ status: 'SENT', attempts: 3, lastError: null });
  const [delivered] = mail.sent();
  expect(mail.sent()).toHaveLength(1);
  expect(delivered.html).toContain('&lt;script&gt;');
  expect(delivered.html).not.toMatch(/<script>|Do not deliver this private text/);
  expect(delivered.text).toContain('http://localhost:3000/capsules/' + item.id);

  const recovering = jobs[1];
  const exhausted = jobs[2];
  await db.notification.update({ where: { id: recovering.id }, data: { status: 'PROCESSING', attempts: 1, maxAttempts: 2, updatedAt: later(-2) } });
  await db.notification.update({ where: { id: exhausted.id }, data: { status: 'PROCESSING', attempts: 2, maxAttempts: 2, updatedAt: later(-2) } });
  mail.alwaysFail(Object.assign(new Error('smtp://user:secret@localhost'), { code: 'ETIMEDOUT' }));
  expect(await worker.processDue(now)).toBe(1);
  expect(await db.notification.findUnique({ where: { id: recovering.id } })).toMatchObject({
    status: 'DEAD', attempts: 2, lastError: 'Mail delivery failed (ETIMEDOUT)',
  });
  expect(await db.notification.findUnique({ where: { id: exhausted.id } })).toMatchObject({
    status: 'DEAD', attempts: 2, lastError: 'Delivery lease expired',
  });
  expect((await db.capsule.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('UNLOCKED');
});

it('records all meaningful actions, filters activity by lifecycle and actor, and paginates without leaking input', async () => {
  const owner = await actor('Owner');
  const editor = await actor('Editor');
  const removed = await actor('Removed');
  const left = await actor('Left');
  const declined = await actor('Declined');
  const recipient = await actor('Recipient');
  const outsider = await actor('Outside');
  const item = await create(owner, 'Draft title');
  const first = await add(item, owner, 'Private memory text');
  const second = await add(item, owner, 'Private second block');
  await api(app).patch(item.path).set(owner.headers).send({ title: 'New title' }).expect(200);
  await api(app).patch(item.path + '/blocks/' + first).set(owner.headers).send({ textContent: 'Secret REST body' }).expect(200);
  await api(app).post(item.path + '/blocks/reorder').set(owner.headers).send({ blockId: second, targetPosition: 0 }).expect(200);
  await api(app).delete(item.path + '/blocks/' + second).set(owner.headers).expect(200);

  for (const user of [editor, removed, left, declined]) {
    const { body } = await invite(item, owner, user.email).expect(201);
    const response = await respond(body.invitation.id, user, user.id === declined.id ? 'decline' : 'accept');
    if (user.id === removed.id) await api(app).delete(item.path + '/members/' + response.body.membership.id).set(owner.headers).expect(204);
    if (user.id === left.id) await api(app).delete(item.path + '/members/me').set(left.headers).expect(204);
  }
  const live = await socket(owner);
  try {
    const joined = await live.timeout(2500).emitWithAck('capsule:join', { capsuleId: item.id });
    const changed = watch(live, 'activity:recorded');
    const pending = await invite(item, owner, 'pending@example.test').expect(201);
    expect(await changed).toMatchObject({ capsuleId: item.id });
    await api(app).delete(item.path + '/invitations/' + pending.body.invitation.id).set(owner.headers).expect(204);
    const expired = await invite(item, owner, 'expired@example.test').expect(201);
    await db.invitation.update({ where: { id: expired.body.invitation.id }, data: { expiresAt: later(-1) } });
    expect(code(await api(app).delete(item.path + '/invitations/' + expired.body.invitation.id).set(owner.headers).expect(409))).toBe('INVITATION_EXPIRED');

    const doc = new Y.Doc();
    const text = doc.getText('content');
    Y.applyUpdate(doc, joined.documents[0].state);
    const vector = Y.encodeStateVector(doc);
    text.insert(text.length, ' a private keystroke');
    const before = await db.activityLog.count({ where: { action: 'BLOCK_UPDATED' } });
    expect(await live.timeout(2500).emitWithAck('yjs:update', { capsuleId: item.id, blockId: first,
      update: Y.encodeStateAsUpdate(doc, vector) })).toMatchObject({ ok: true });
    doc.destroy();
    expect(await db.activityLog.count({ where: { action: 'BLOCK_UPDATED' } })).toBe(before);
  } finally { live.disconnect(); }

  await grant(item, owner, recipient.email);
  const excess = await grant(item, owner, 'never-visible@example.test');
  await api(app).delete(item.path + '/recipients/' + excess.body.recipient.id).set(owner.headers).expect(204);
  await activity(item, recipient).expect(404);
  await activity(item, outsider).expect(404);
  await activity(item, editor).expect(200);
  for (const query of ['?page=0', '?page=1.2', '?limit=51', '?limit=0', '?restore=1']) await activity(item, owner, query).expect(400);

  const configured = await settings(item, owner, clockVote(later(12)));
  const condition = configured.body.progress.children[1].id as string;
  await seal(item, owner).expect(200);
  expect((await api(app).get(item.path).set(recipient.headers).expect(200)).body.capsule.capabilities.canViewActivity).toBe(false);
  await activity(item, recipient).expect(403);
  await activity(item, editor).expect(200);
  await approve(item, owner, condition).expect(200);
  expect((await approve(item, owner, condition).expect(200)).body.alreadyApproved).toBe(true);
  await approve(item, editor, condition).expect(200);
  await app.get(LifecycleSchedulerService).reconcile(later(13));
  const { body, text } = await activity(item, recipient, '?limit=50').expect(200);
  expect(body.items.length).toBeGreaterThan(20);
  expect(new Set(body.items.map((item: { action: string }) => item.action))).toEqual(new Set(Object.values(ActivityAction)));
  expect(body.items.filter((entry: { action: string }) => entry.action === 'APPROVAL_RECORDED')).toHaveLength(2);
  expect(body.items.filter((entry: { action: string }) => entry.action === 'INVITATION_REVOKED')).toHaveLength(1);
  expect(body.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ action: 'CAPSULE_RENAMED', actorType: 'USER', actor: { id: owner.id, name: owner.name },
      metadata: { oldTitle: 'Draft title', newTitle: 'New title' } }),
    expect.objectContaining({ action: 'BLOCK_REORDERED', metadata: { blockId: second, oldPosition: 1, newPosition: 0 } }),
    expect.objectContaining({ action: 'CAPSULE_UNLOCKED', actorType: 'SYSTEM', actor: null }),
  ]));
  for (const secret of [owner.email, recipient.email, declined.email, editor.token, 'Private memory text', 'Secret REST body', 'a private keystroke',
    'tokenHash', 'caption', 'storageKey', 'originalFilename', 'password']) expect(text).not.toContain(secret);
  const page1 = await activity(item, owner, '?limit=3').expect(200);
  const page2 = await activity(item, owner, '?limit=3&page=2').expect(200);
  expect(page1.body.pagination).toMatchObject({ page: 1, limit: 3, total: body.items.length, hasNextPage: true, hasPrevPage: false });
  expect(page2.body.pagination).toMatchObject({ page: 2, hasPrevPage: true });
  expect(page1.body.items.concat(page2.body.items)).toEqual(body.items.slice(0, 6));
  await api(app).post(item.path + '/activity').set(owner.headers).send({ action: 'restore' }).expect(404);
}, 16000);

it('returns a scheduled draft failure to the owner only and leaves legacy drafts without history readable', async () => {
  const owner = await actor();
  const editor = await actor('Editor');
  const item = await db.capsule.create({ data: { ownerId: owner.id, title: 'Legacy draft', lastSealError: 'Add a private memory block' } });
  await db.capsuleMember.create({ data: { capsuleId: item.id, userId: editor.id } });
  const path = capsules + '/' + item.id;
  expect((await api(app).get(path).set(owner.headers).expect(200)).body.capsule.lastSealError).toBe('Add a private memory block');
  expect((await api(app).get(path).set(editor.headers).expect(200)).body.capsule.lastSealError).toBeNull();
  expect((await api(app).get(path + '/settings').set(editor.headers).expect(200)).body.lastSealError).toBeNull();
  expect((await activity({ ...item, path }, editor).expect(200)).body).toMatchObject({
    items: [], pagination: { total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
  });
});

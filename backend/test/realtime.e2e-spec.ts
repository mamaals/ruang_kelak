import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { io, ManagerOptions, Socket, SocketOptions } from 'socket.io-client';
import * as Y from 'yjs';
import { CONFIG, Config } from '../src/common/config/env';
import { PrismaService } from '../src/common/prisma.service';
import { jwtScope } from '../src/modules/auth/guards';
import { api, authHeader, createTestApp, endpoint, fixture, loginAndGetTokens, resetDatabase, root } from './helpers/app';

let app: INestApplication;
let db: PrismaService;
let base: string;
const clients = new Set<Socket>();
const capsules = root + '/capsules';

async function start() {
  ({ app, db } = await createTestApp());
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl() + '/realtime';
}

async function stop() {
  for (const client of clients) client.disconnect();
  clients.clear();
  await app.close();
}

beforeAll(start);
beforeEach(async () => resetDatabase(db));
afterEach(() => {
  for (const client of clients) client.disconnect();
  clients.clear();
  jest.restoreAllMocks();
});
afterAll(async () => {
  await resetDatabase(db);
  await stop();
});

function client(token?: string, options?: Partial<ManagerOptions & SocketOptions>) {
  const socket = io(base, { auth: token ? { token } : {}, transports: ['websocket'],
    forceNew: true, autoConnect: false, reconnection: false, timeout: 1500, ...options });
  clients.add(socket);
  return socket;
}

function connect(socket: Socket) {
  return new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
    socket.connect();
  });
}

function event<T = unknown>(socket: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const listener = (result: T) => { clearTimeout(timer); resolve(result); };
    const timer = setTimeout(() => { socket.off(name, listener); reject(new Error('Missing event: ' + name)); }, 2000);
    socket.once(name, listener);
  });
}

const send = (socket: Socket, name: string, payload: object) => socket.timeout(2000).emitWithAck(name, payload)
  .catch((cause: unknown) => { throw new Error('No acknowledgement: ' + name, { cause }); });
const joinRoom = (socket: Socket, capsuleId: string) => send(socket, 'capsule:join', { capsuleId });
const edit = (socket: Socket, capsuleId: string, blockId: string, update: Uint8Array) =>
  send(socket, 'yjs:update', { capsuleId, blockId, update });

function assertError(result: unknown, statusCode: number, code: string) {
  expect(result).toMatchObject({ ok: false, error: { statusCode, code } });
}

async function actor(slug: string) {
  const email = slug + '@example.test';
  const { body } = await api(app).post(endpoint('register')).send({ ...fixture, name: slug, email }).expect(201);
  const { body: login } = await loginAndGetTokens(app, email);
  const token = login.accessToken as string;
  return { id: body.user.id as string, email, token, headers: authHeader(token) };
}
type Actor = Awaited<ReturnType<typeof actor>>;

async function draft(owner: Actor) {
  const { body } = await api(app).post(capsules).set(owner.headers).send({ title: 'Shared history' }).expect(201);
  const id = body.capsule.id as string;
  const path = capsules + '/' + id;
  return { id, path, blocks: path + '/blocks' };
}

async function grantEditor(path: string, owner: Actor, editor: Actor) {
  const { body } = await api(app).post(path + '/invitations').set(owner.headers).send({ email: editor.email }).expect(201);
  const accepted = await api(app).post(root + '/invitations/' + body.invitation.id + '/accept').set(editor.headers).expect(200);
  return accepted.body.membership.id as string;
}

async function textBlock(path: string, owner: Actor, textContent: string) {
  const { body } = await api(app).post(path).set(owner.headers).send({ type: 'TEXT', textContent }).expect(201);
  return body.block as { id: string; textContent: string };
}

function loadDoc(state?: Uint8Array) {
  const doc = new Y.Doc();
  doc.getText('content');
  if (state) Y.applyUpdate(doc, state);
  return doc;
}

function insert(doc: Y.Doc, at: number, value: string) {
  const before = Y.encodeStateVector(doc);
  doc.getText('content').insert(at, value);
  return Y.encodeStateAsUpdate(doc, before);
}

function signed(id: string, seconds: number) {
  return app.get(JwtService).sign({ sub: id, type: 'access' }, {
    ...jwtScope, algorithm: 'HS256', secret: app.get<Config>(CONFIG).accessSecret, expiresIn: seconds,
  });
}

it('requires an active identity and handshake.auth JWT, with strict browser origins', async () => {
  const owner = await actor('owner');
  for (const socket of [client(), client('invalid'), client(signed(owner.id, -60)), client(signed(randomUUID(), 60)),
    client(undefined, { query: { token: owner.token } }), client(owner.token, { query: { access_token: owner.token } })]) {
    await expect(connect(socket)).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED', statusCode: 401 } });
  }
  await expect(connect(client(owner.token, { extraHeaders: { Origin: 'http://untrusted.test' } }))).rejects.toThrow();
  await expect(connect(client(owner.token, { extraHeaders: { Origin: 'http://localhost:3000' } }))).resolves.toBeUndefined();
});

it('manages token refresh without changing the socket identity and disconnects expired sessions', async () => {
  const owner = await actor('owner');
  const outsider = await actor('other');
  const { id } = await draft(owner);
  const renewed = client(signed(owner.id, 10));
  const expiring = client(signed(owner.id, 10));
  await Promise.all([connect(renewed), connect(expiring)]);
  assertError(await send(renewed, 'auth:refresh', { token: outsider.token }), 401, 'UNAUTHORIZED');
  expect(await send(renewed, 'auth:refresh', { token: owner.token })).toEqual({ ok: true });
  // Keep the simulated time within the transport heartbeat window.
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 11_000);
  try {
    const disconnected = event(expiring, 'disconnect');
    assertError(await joinRoom(expiring, id), 401, 'TOKEN_EXPIRED');
    await expect(disconnected).resolves.toBe('io server disconnect');
    expect(renewed.connected).toBe(true);
    expect(await joinRoom(renewed, id)).toMatchObject({ ok: true });
  } finally { clock.mockRestore(); }
}, 7000);

it('hides drafts from non-members and exposes only metadata while sealed', async () => {
  const owner = await actor('owner');
  const recipient = await actor('recipient');
  const outsider = await actor('other');
  const { id, path, blocks } = await draft(owner);
  const block = await textBlock(blocks, owner, 'Private');
  await api(app).post(path + '/recipients').set(owner.headers).send({ email: recipient.email }).expect(201);
  const ownerSocket = client(owner.token);
  const recipientSocket = client(recipient.token);
  const outsideSocket = client(outsider.token);
  await Promise.all([connect(ownerSocket), connect(recipientSocket), connect(outsideSocket)]);
  assertError(await joinRoom(ownerSocket, 'invalid'), 400, 'VALIDATION_ERROR');
  assertError(await joinRoom(outsideSocket, id), 404, 'NOT_FOUND');
  assertError(await joinRoom(recipientSocket, id), 404, 'NOT_FOUND');

  await db.capsule.update({ where: { id }, data: { status: 'SEALED' } });
  expect(await joinRoom(ownerSocket, id)).toMatchObject({ ok: true, status: 'SEALED', documents: [] });
  expect(await joinRoom(recipientSocket, id)).toMatchObject({ ok: true, role: 'RECIPIENT', documents: [] });
  assertError(await send(ownerSocket, 'yjs:sync', { capsuleId: id, blockId: block.id }), 403, 'STORY_SEALED');
  assertError(await edit(ownerSocket, id, block.id, insert(loadDoc(), 0, 'forbidden')), 409, 'CAPSULE_NOT_DRAFT');

  await db.capsule.update({ where: { id }, data: { status: 'UNLOCKED' } });
  const unlocked = await joinRoom(recipientSocket, id);
  expect(unlocked).toMatchObject({ ok: true, status: 'UNLOCKED', documents: [{ blockId: block.id }] });
  expect(loadDoc(unlocked.documents[0].state).getText('content').toString()).toBe('Private');
  assertError(await edit(recipientSocket, id, block.id, insert(loadDoc(), 0, 'forbidden')), 403, 'FORBIDDEN');
});

it('broadcasts committed structural and REST text edits and evicts a deleted capsule', async () => {
  const owner = await actor('owner');
  const editor = await actor('editor');
  const { id, path, blocks } = await draft(owner);
  await grantEditor(path, owner, editor);
  const watcher = client(editor.token);
  await connect(watcher);
  expect(await joinRoom(watcher, id)).toMatchObject({ ok: true, role: 'COLLABORATOR' });

  const created = event(watcher, 'block:created');
  const one = await textBlock(blocks, owner, 'first');
  expect(await created).toMatchObject({ capsuleId: id, actorId: owner.id, block: one });
  const two = await textBlock(blocks, owner, 'second');
  const changed = event(watcher, 'block:updated');
  const delta = event<{ update: Uint8Array }>(watcher, 'yjs:update');
  const state = await send(watcher, 'yjs:sync', { capsuleId: id, blockId: one.id });
  const doc = loadDoc(state.state);
  await api(app).patch(blocks + '/' + one.id).set(owner.headers).send({ textContent: 'REST edit' }).expect(200);
  Y.applyUpdate(doc, (await delta).update);
  expect(doc.getText('content').toString()).toBe('REST edit');
  expect(await changed).toMatchObject({ block: { id: one.id, textContent: 'REST edit' } });

  const reordered = event(watcher, 'blocks:reordered');
  await api(app).post(blocks + '/reorder').set(owner.headers).send({ blockId: two.id, targetPosition: 0 }).expect(200);
  expect(await reordered).toMatchObject({ blocks: [{ id: two.id }, { id: one.id }] });
  const deleted = event(watcher, 'block:deleted');
  await api(app).delete(blocks + '/' + one.id).set(owner.headers).expect(200);
  expect(await deleted).toMatchObject({ deletedBlockId: one.id, blocks: [{ id: two.id }] });
  expect(await db.documentState.findUnique({ where: { blockId: one.id } })).toBeNull();

  const renamed = event(watcher, 'capsule:renamed');
  await api(app).patch(path).set(owner.headers).send({ title: 'Renamed' }).expect(200);
  expect(await renamed).toMatchObject({ title: 'Renamed' });
  const deletedCapsule = event(watcher, 'capsule:deleted');
  await api(app).delete(path).set(owner.headers).expect(204);
  expect(await deletedCapsule).toMatchObject({ capsuleId: id });
  assertError(await send(watcher, 'yjs:sync', { capsuleId: id, blockId: two.id }), 404, 'NOT_FOUND');
});

it('converges concurrent edits, initializes legacy blocks once and persists after restart', async () => {
  const owner = await actor('owner');
  const editor = await actor('editor');
  const { id, path } = await draft(owner);
  await grantEditor(path, owner, editor);
  const legacy = await db.memoryBlock.create({ data: {
    capsuleId: id, creatorId: owner.id, type: 'TEXT', position: 0, textContent: 'middle',
  } });
  const first = client(owner.token);
  const second = client(editor.token);
  await Promise.all([connect(first), connect(second)]);
  const [a, b] = await Promise.all([joinRoom(first, id), joinRoom(second, id)]);
  expect(a.documents[0].state).toEqual(b.documents[0].state);
  const one = loadDoc(a.documents[0].state);
  const two = loadDoc(b.documents[0].state);
  const toFirst = event<{ update: Uint8Array }>(first, 'yjs:update');
  const toSecond = event<{ update: Uint8Array }>(second, 'yjs:update');
  const update = insert(one, 0, '👋 ');
  const replies = await Promise.all([
    edit(first, id, legacy.id, update),
    edit(second, id, legacy.id, insert(two, 6, ' end')),
  ]);
  expect(replies.every(reply => reply.ok)).toBe(true);
  expect(replies.map(reply => reply.revision).sort()).toEqual([1, 2]);
  Y.applyUpdate(one, (await toFirst).update);
  Y.applyUpdate(two, (await toSecond).update);

  const expected = '👋 middle end';
  expect(one.getText('content').toString()).toBe(expected);
  expect(two.getText('content').toString()).toBe(expected);
  expect(await db.memoryBlock.findUnique({ where: { id: legacy.id } })).toMatchObject({ textContent: expected });
  const committed = await db.documentState.findUniqueOrThrow({ where: { blockId: legacy.id } });
  expect(committed.revision).toBe(2);
  expect(await edit(first, id, legacy.id, update)).toMatchObject({ ok: true, revision: 2, textContent: expected });
  await stop();
  await start();
  const reconnected = client(owner.token);
  await connect(reconnected);
  expect((await joinRoom(reconnected, id)).documents[0]).toMatchObject({
    blockId: legacy.id, revision: 2, state: Buffer.from(committed.yjsState),
  });
  expect((await db.memoryBlock.findUniqueOrThrow({ where: { id: legacy.id } })).textContent).toBe(expected);
});

it('never acknowledges or broadcasts rolled-back changes and rejects invalid or delayed updates', async () => {
  const owner = await actor('owner');
  const { id, blocks } = await draft(owner);
  const block = await textBlock(blocks, owner, 'Before');
  const a = client(owner.token);
  const b = client(owner.token);
  await Promise.all([connect(a), connect(b)]);
  const [snapshot] = await Promise.all([joinRoom(a, id), joinRoom(b, id)]);
  const blockEvents = jest.fn();
  const textEvents = jest.fn();
  b.on('block:created', blockEvents);
  b.on('yjs:update', textEvents);
  const doc = loadDoc(snapshot.documents[0].state);
  const delta = insert(doc, 6, ' after');
  const transact = db.$transaction.bind(db);
  const rollback = jest.spyOn(db, '$transaction').mockImplementationOnce(work =>
    transact(async tx => { await work(tx); throw new Error('Simulated commit failure'); }));
  assertError(await edit(a, id, block.id, delta), 503, 'SERVICE_UNAVAILABLE');
  expect(rollback).toHaveBeenCalledTimes(1);
  expect(await db.memoryBlock.findUnique({ where: { id: block.id } })).toMatchObject({ textContent: 'Before' });
  expect(await db.documentState.findUnique({ where: { blockId: block.id } })).toMatchObject({ revision: 0 });
  assertError(await edit(a, id, block.id, Uint8Array.of(255)), 400, 'VALIDATION_ERROR');
  assertError(await edit(a, id, block.id, insert(loadDoc(), 0, '\u200b')), 400, 'VALIDATION_ERROR');
  assertError(await edit(a, id, block.id, insert(loadDoc(), 0, 'x'.repeat(50_001))), 400, 'VALIDATION_ERROR');
  const nonText = new Y.Doc();
  nonText.getMap('content').set('secret', 'unexpected');
  assertError(await edit(a, id, block.id, Y.encodeStateAsUpdate(nonText)), 400, 'VALIDATION_ERROR');
  const unsupported = loadDoc();
  unsupported.getMap('extra').set('secret', 'unexpected');
  assertError(await edit(a, id, block.id, Y.encodeStateAsUpdate(unsupported)), 400, 'VALIDATION_ERROR');
  await api(app).post(blocks).set(owner.headers).send({ type: 'TEXT', caption: 'invalid' }).expect(400);
  rollback.mockImplementationOnce(work =>
    transact(async tx => { await work(tx); throw new Error('Simulated commit failure'); }));
  await api(app).post(blocks).set(owner.headers).send({ type: 'TEXT', textContent: 'Must roll back' }).expect(500);
  expect(await db.memoryBlock.count({ where: { capsuleId: id } })).toBe(1);
  await delay(50);
  expect(blockEvents).not.toHaveBeenCalled();
  expect(textEvents).not.toHaveBeenCalled();
  expect(await edit(a, id, block.id, delta)).toMatchObject({ ok: true, revision: 1, textContent: 'Before after' });

  await api(app).delete(blocks + '/' + block.id).set(owner.headers).expect(200);
  assertError(await edit(a, id, block.id, delta), 404, 'BLOCK_NOT_FOUND');
  expect(await db.memoryBlock.findUnique({ where: { id: block.id } })).toBeNull();
});

it('counts distinct users across tabs and evicts revoked members before later broadcasts', async () => {
  const owner = await actor('owner');
  const editor = await actor('editor');
  const { id, path, blocks } = await draft(owner);
  const memberId = await grantEditor(path, owner, editor);
  const block = await textBlock(blocks, owner, 'Keep');
  const watcher = client(owner.token);
  const joined = client(editor.token);
  const otherTab = client(editor.token);
  await Promise.all([connect(watcher), connect(joined), connect(otherTab)]);
  expect((await joinRoom(watcher, id)).onlineUsers).toHaveLength(1);
  const notified = event(watcher, 'presence:updated');
  await joinRoom(joined, id);
  expect(await notified).toMatchObject({ onlineUsers: [{ userId: owner.id }, { userId: editor.id }] });
  expect((await joinRoom(otherTab, id)).onlineUsers).toHaveLength(2);
  expect(await send(otherTab, 'capsule:leave', { capsuleId: id })).toEqual({ ok: true });
  expect((await joinRoom(otherTab, id)).onlineUsers).toHaveLength(2);
  const anotherTabLeft = event(watcher, 'presence:updated');
  otherTab.disconnect();
  expect(await anotherTabLeft).toMatchObject({ onlineUsers: [{ userId: owner.id }, { userId: editor.id }] });

  const unauthorizedBroadcast = jest.fn();
  joined.on('block:created', unauthorizedBroadcast);
  const revoked = event(joined, 'membership:revoked');
  const reduced = event(watcher, 'presence:updated');
  await api(app).delete(path + '/members/' + memberId).set(owner.headers).expect(204);
  expect(await revoked).toEqual({ capsuleId: id, reason: 'REMOVED' });
  expect(await reduced).toEqual({ capsuleId: id, onlineUsers: [{ userId: owner.id, name: 'owner' }] });
  await textBlock(blocks, owner, 'New private block');
  assertError(await edit(joined, id, block.id, insert(loadDoc(), 0, 'stale')), 404, 'NOT_FOUND');
  assertError(await joinRoom(joined, id), 404, 'NOT_FOUND');
  expect(unauthorizedBroadcast).not.toHaveBeenCalled();
});

it('rate limits per socket and drops oversized transport frames without mutation', async () => {
  const owner = await actor('owner');
  const { id, blocks } = await draft(owner);
  const block = await textBlock(blocks, owner, 'Keep');
  const limited = client(owner.token);
  const independent = client(owner.token);
  const config = app.get<Config>(CONFIG);
  const previous = config.wsRateLimitPerSec;
  config.wsRateLimitPerSec = 2;
  try {
    await Promise.all([connect(limited), connect(independent)]);
    expect(await joinRoom(limited, id)).toMatchObject({ ok: true });
    expect(await send(limited, 'yjs:sync', { capsuleId: id, blockId: block.id })).toMatchObject({ ok: true });
    assertError(await edit(limited, id, block.id, insert(loadDoc(), 0, 'rate blocked')), 429, 'RATE_LIMIT_EXCEEDED');
    expect(await joinRoom(independent, id)).toMatchObject({ ok: true });
    const disconnected = event(independent, 'disconnect');
    independent.emit('yjs:update', { capsuleId: id, blockId: block.id, update: Buffer.alloc(256 * 1024 + 1) });
    await disconnected;
    expect(await db.documentState.findUnique({ where: { blockId: block.id } })).toMatchObject({ revision: 0 });
    expect(await db.memoryBlock.findUnique({ where: { id: block.id } })).toMatchObject({ textContent: 'Keep' });
  } finally { config.wsRateLimitPerSec = previous; }
});

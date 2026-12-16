import { INestApplication } from '@nestjs/common';
import crypto, { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { CONFIG, Config } from '../src/common/config/env';
import { throttle } from '../src/common/config/throttle.constants';
import { PrismaService } from '../src/common/prisma.service';
import { InvitationNotificationSeam } from '../src/modules/sharing/invitation-notification.seam';
import { MembershipEventsService } from '../src/modules/sharing/membership-events.service';
import { api, authHeader, createTestApp, endpoint, fixture, loginAndGetTokens, resetDatabase, root } from './helpers/app';

let app: INestApplication;
let db: PrismaService;
const capsules = root + '/capsules';
const inbox = root + '/invitations';
const jpeg = Buffer.from('ffd8ffdbe00001020304ffd9', 'hex');

beforeAll(async () => { ({ app, db } = await createTestApp()); });
beforeEach(async () => resetDatabase(db));
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await resetDatabase(db);
  const { mediaStorageDir } = app.get<Config>(CONFIG);
  await app.close();
  await rm(mediaStorageDir, { force: true, recursive: true });
});

async function actor(email = fixture.email, name = fixture.name) {
  const { body } = await api(app).post(endpoint('register')).send({ ...fixture, email, name }).expect(201);
  const login = await loginAndGetTokens(app, email);
  return { id: body.user.id as string, email: body.user.email as string, headers: authHeader(login.body.accessToken) };
}

type Actor = Awaited<ReturnType<typeof actor>>;

async function draft(owner: Actor, title = 'A shared story') {
  const { body } = await api(app).post(capsules).set(owner.headers).send({ title }).expect(201);
  const id = body.capsule.id as string;
  return { id, path: capsules + '/' + id };
}

const invite = (path: string, owner: Actor, email: string) =>
  api(app).post(path + '/invitations').set(owner.headers).send({ email });
const grant = (path: string, owner: Actor, email: string) =>
  api(app).post(path + '/recipients').set(owner.headers).send({ email });
const answer = (id: string, actor: Actor, decision: 'accept' | 'decline' = 'accept') =>
  api(app).post(inbox + '/' + id + '/' + decision).set(actor.headers);
const upload = (path: string, actor: Actor) =>
  api(app).post(path + '/media').set(actor.headers).field('mediaType', 'IMAGE')
    .attach('file', jpeg, { filename: 'memory.jpg', contentType: 'image/jpeg' });
const code = (response: { body: { error: { code: string } } }) => response.body.error.code;

async function join(path: string, owner: Actor, collaborator: Actor) {
  const { body: { invitation } } = await invite(path, owner, collaborator.email).expect(201);
  const { body } = await answer(invitation.id, collaborator).expect(200);
  return body.membership.id as string;
}

it('normalizes invitations, notifies inside the transaction, and only persists a token hash', async () => {
  const owner = await actor();
  const { id, path } = await draft(owner);
  const seam = app.get(InvitationNotificationSeam);
  const notify = jest.spyOn(seam, 'queue');
  const address = 'future@example.test';
  const fixed = Buffer.alloc(32, 62);
  const random = jest.spyOn(crypto, 'randomBytes')
    .mockReturnValueOnce(fixed as never);
  const created = await invite(path, owner, '  FUTURE@Example.TEST  ').expect(201);
  random.mockRestore();
  const { invitation } = created.body;
  expect(created.body).toMatchObject({ notificationQueued: true, invitation: {
    email: address, status: 'PENDING', role: 'COLLABORATOR',
  } });
  const row = await db.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
  const token = fixed.toString('base64url');
  const expected = createHmac('sha256', app.get<Config>(CONFIG).pepper).update('invitation:' + token).digest('hex');
  expect(row.tokenHash).toBe(expected);
  expect(row.inviteeUserId).toBeNull();
  expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(6 * 86400000);
  expect(notify).toHaveBeenCalledWith(expect.anything(), { id: invitation.id, capsuleId: id });
  expect(created.text).not.toMatch(/token(?:Hash)?/i);
  expect(created.text).not.toContain(token);
  expect(created.text).not.toContain(row.tokenHash);
  const listed = await api(app).get(path + '/invitations').set(owner.headers).expect(200);
  expect(listed.body.invitations).toEqual([invitation]);
  expect(listed.text).not.toContain(row.tokenHash);

  await grant(path, owner, address).expect(201);
  const future = await actor('FUTURE@Example.TEST');
  expect(await db.invitation.findUnique({ where: { id: invitation.id } })).toMatchObject({ inviteeUserId: future.id });
  expect(await db.capsuleRecipient.findFirst({ where: { recipientEmail: address } })).toMatchObject({ userId: future.id });
  expect((await api(app).get(inbox).set(future.headers).expect(200)).body.invitations[0]).toMatchObject({
    id: invitation.id, capsuleId: id, capsuleTitle: 'A shared story', inviter: { id: owner.id, name: fixture.name },
  });
  await api(app).delete(path + '/invitations/' + invitation.id).set(owner.headers).expect(204);
  expect(code(await answer(invitation.id, future).expect(409))).toBe('INVITATION_NOT_PENDING');

  notify.mockRejectedValueOnce(new Error('Simulated notification failure'));
  await invite(path, owner, 'rollback@example.test').expect(500);
  expect(await db.invitation.count({ where: { inviteeEmail: 'rollback@example.test' } })).toBe(0);
});

it('enforces invitation ownership and rejects duplicates and non-draft changes', async () => {
  const owner = await actor();
  const editor = await actor('editor@example.test');
  const outsider = await actor('outsider@example.test');
  const { id, path } = await draft(owner);
  await join(path, owner, editor);
  await api(app).get(path + '/invitations').set(editor.headers).expect(403);
  await api(app).get(path + '/invitations').set(outsider.headers).expect(404);
  await invite(path, editor, 'guest@example.test').expect(403);
  await invite(path, outsider, 'guest@example.test').expect(404);
  await invite(path, owner, owner.email.toUpperCase()).expect(400);
  expect(code(await invite(path, owner, editor.email).expect(409))).toBe('ALREADY_MEMBER');
  await invite(path, owner, 'K@example.test').expect(400);
  await invite(path, owner, 'guest@example.test').expect(201);
  expect(code(await invite(path, owner, 'GUEST@example.test').expect(409))).toBe('INVITATION_ALREADY_PENDING');
  await db.capsule.update({ where: { id }, data: { status: 'SEALED' } });
  expect(code(await invite(path, owner, 'second@example.test').expect(409))).toBe('CAPSULE_NOT_DRAFT');
  await api(app).get(path + '/invitations').set(owner.headers).expect(200);
});

it('serializes acceptance, hides invitations from the wrong identity, and updates workspace scopes', async () => {
  const owner = await actor();
  const editor = await actor('editor@example.test', 'Editor');
  const outsider = await actor('outsider@example.test', 'Outsider');
  const { id, path } = await draft(owner);
  const { body: { invitation } } = await invite(path, owner, editor.email).expect(201);
  await answer(invitation.id, outsider).expect(404);
  await answer(invitation.id, outsider, 'decline').expect(404);
  await api(app).get(path).set(editor.headers).expect(404);
  expect((await api(app).get(capsules).set(editor.headers).expect(200)).body.counts).toEqual({
    all: 0, owned: 0, shared: 0, invitations: 1,
  });
  const responses = await Promise.all([answer(invitation.id, editor), answer(invitation.id, editor)]);
  expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
  expect(code(responses.find(response => response.status === 409)!)).toBe('INVITATION_NOT_PENDING');
  expect(await db.capsuleMember.count({ where: { capsuleId: id, userId: editor.id, status: 'ACTIVE' } })).toBe(1);
  expect(await db.capsuleMember.count({ where: { capsuleId: id, userId: owner.id } })).toBe(0);
  const workspace = await api(app).get(capsules).query({ scope: 'shared', search: 'SHARED', status: 'DRAFT' }).set(editor.headers).expect(200);
  expect(workspace.body).toMatchObject({
    counts: { all: 1, owned: 0, shared: 1, invitations: 0 },
    items: [{ id, role: 'COLLABORATOR', memberCount: 2 }],
  });
  expect((await api(app).get(path).set(editor.headers).expect(200)).body.capsule).toMatchObject({
    role: 'COLLABORATOR', memberCount: 2, capabilities: { canEditStory: true, canLeave: true, canManageSharing: false },
  });
  const ownerMembers = await api(app).get(path + '/members').set(owner.headers).expect(200);
  const editorMembers = await api(app).get(path + '/members').set(editor.headers).expect(200);
  expect(ownerMembers.body).toMatchObject({ owner: { id: owner.id }, members: [{ email: editor.email, name: 'Editor' }] });
  expect(editorMembers.body.members[0]).not.toHaveProperty('email');
});

it('declines without granting access, commits expiration, and blocks responses after a seal', async () => {
  const owner = await actor();
  const editor = await actor('editor@example.test');
  const { id, path } = await draft(owner);
  const send = async () => (await invite(path, owner, editor.email).expect(201)).body.invitation.id as string;
  const first = await send();
  expect((await answer(first, editor, 'decline').expect(200)).body.invitation.status).toBe('DECLINED');
  expect(await db.capsuleMember.count()).toBe(0);
  await api(app).get(path).set(editor.headers).expect(404);

  const second = await send();
  await db.invitation.update({ where: { id: second }, data: { expiresAt: new Date(0) } });
  expect(code(await answer(second, editor).expect(409))).toBe('INVITATION_EXPIRED');
  expect(await db.invitation.findUnique({ where: { id: second } })).toMatchObject({ status: 'EXPIRED' });
  const third = await send();
  await db.capsule.update({ where: { id }, data: { status: 'SEALED' } });
  expect(code(await answer(third, editor).expect(409))).toBe('CAPSULE_NOT_DRAFT');
  expect(code(await answer(third, editor, 'decline').expect(409))).toBe('CAPSULE_NOT_DRAFT');
  expect((await api(app).get(inbox).set(editor.headers).expect(200)).body.invitations).toEqual([]);
  expect(await db.capsuleMember.count()).toBe(0);
});

it('reissues and lists expired invitations without violating pending uniqueness', async () => {
  const owner = await actor();
  const { path } = await draft(owner);
  const email = 'expiry@example.test';
  const send = async () => (await invite(path, owner, email).expect(201)).body.invitation.id as string;
  const first = await send();
  await db.invitation.update({ where: { id: first }, data: { expiresAt: new Date(0) } });
  const replacement = await send();
  expect(await db.invitation.findUnique({ where: { id: first } })).toMatchObject({ status: 'EXPIRED' });
  await db.invitation.update({ where: { id: replacement }, data: { expiresAt: new Date(0) } });
  expect((await api(app).get(path + '/invitations').set(owner.headers).expect(200)).body.invitations).toEqual([]);
  expect(await db.invitation.findUnique({ where: { id: replacement } })).toMatchObject({ status: 'EXPIRED' });
});

it('enforces per-user invitation and response limits and the rolling per-capsule limit', async () => {
  const owner = await actor();
  const otherOwner = await actor('other-owner@example.test');
  const editor = await actor('editor@example.test');
  const first = await draft(owner);
  const second = await draft(owner);
  const other = await draft(otherOwner);
  const original = { invites: throttle.invite.limit, responses: throttle.inviteRespond.limit };
  try {
    throttle.invite.limit = 10;
    for (let index = 0; index < 10; index++) await invite(first.path, owner, 'person' + index + '@example.test').expect(201);
    const limited = await invite(second.path, owner, editor.email).expect(429);
    expect(code(limited)).toBe('RATE_LIMIT_EXCEEDED');
    expect(Number(limited.get('Retry-After'))).toBeGreaterThan(0);
    const { body: { invitation } } = await invite(other.path, otherOwner, editor.email).expect(201);
    throttle.inviteRespond.limit = 1;
    await answer(randomUUID(), editor).expect(404);
    expect(code(await answer(invitation.id, editor, 'decline').expect(429))).toBe('RATE_LIMIT_EXCEEDED');
    throttle.invite.limit = original.invites;
    const seeded = Array.from({ length: 20 }, (_, index) => ({
      capsuleId: first.id, inviterId: owner.id, inviteeEmail: 'daily' + index + '@example.test',
      tokenHash: randomBytes(32).toString('hex'), expiresAt: new Date(Date.now() + 3600000),
    }));
    await db.invitation.createMany({ data: seeded });
    const daily = await invite(first.path, owner, editor.email).expect(429);
    expect(code(daily)).toBe('RATE_LIMIT_EXCEEDED');
    expect(Number(daily.get('Retry-After'))).toBeGreaterThan(0);
    expect(await db.invitation.count({ where: { capsuleId: first.id } })).toBe(30);
  } finally {
    throttle.invite.limit = original.invites;
    throttle.inviteRespond.limit = original.responses;
  }
});

it('retains contributed blocks and revokes capsule, block and media access after leave or removal', async () => {
  const owner = await actor();
  const editor = await actor('editor@example.test');
  const { id, path } = await draft(owner);
  const memberId = await join(path, owner, editor);
  await api(app).patch(path).set(editor.headers).send({ title: 'Cannot rename' }).expect(403);
  await api(app).delete(path).set(editor.headers).expect(403);
  await api(app).delete(path + '/members/' + memberId).set(editor.headers).expect(403);
  expect(code(await api(app).delete(path + '/members/me').set(owner.headers).expect(400))).toBe('OWNER_CANNOT_LEAVE');

  const blocks = path + '/blocks';
  const { body: { block: original } } = await api(app).post(blocks).set(owner.headers)
    .send({ type: 'TEXT', textContent: 'Original' }).expect(201);
  const edit = await api(app).patch(blocks + '/' + original.id).set(editor.headers).send({ textContent: 'Edited' }).expect(200);
  expect(edit.body.block.creator.id).toBe(owner.id);
  const { body: { asset } } = await upload(path, editor).expect(201);
  const { body: { block } } = await api(app).post(blocks).set(editor.headers)
    .send({ type: 'IMAGE', mediaAssetId: asset.id }).expect(201);
  const media = root + '/media/' + asset.id;
  await api(app).get(media).set(editor.headers).expect(200);
  const committed: string[] = [];
  const unsubscribe = app.get(MembershipEventsService).onRevoked(async event => {
    if (event.capsuleId === id) {
      const member = await db.capsuleMember.findUniqueOrThrow({ where: { id: memberId } });
      committed.push(member.status + '/' + event.reason);
    }
  });
  try {
    await api(app).delete(path + '/members/me').set(editor.headers).expect(204);
    for (const target of [path, blocks, media, path + '/members']) await api(app).get(target).set(editor.headers).expect(404);
    await upload(path, editor).expect(404);
    await join(path, owner, editor);
    await api(app).delete(path + '/members/' + memberId).set(owner.headers).expect(204);
    await api(app).get(path).set(editor.headers).expect(404);
    await api(app).delete(path + '/members/' + memberId).set(owner.headers).expect(404);
    expect(committed).toEqual(['LEFT/LEFT', 'REMOVED/REMOVED']);
  } finally { unsubscribe(); }
  expect((await api(app).get(blocks).set(owner.headers).expect(200)).body.blocks).toEqual([
    expect.objectContaining({ id: original.id, textContent: 'Edited' }),
    expect.objectContaining({ id: block.id, creator: expect.objectContaining({ id: editor.id }) }),
  ]);
  await api(app).get(media).set(owner.headers).expect(200);
});

it('gates recipient access uniformly by capsule state and supports re-designation', async () => {
  const owner = await actor();
  const reader = await actor('reader-two@example.test');
  const { id, path } = await draft(owner);
  await grant(path, owner, owner.email).expect(201);
  const first = await grant(path, owner, reader.email.toUpperCase()).expect(201);
  expect(first.body.recipient).toMatchObject({ email: reader.email, userId: reader.id, status: 'ACTIVE' });
  expect(code(await grant(path, owner, reader.email).expect(409))).toBe('DUPLICATE_GRANT');
  const recipientPath = path + '/recipients/' + first.body.recipient.id;
  await api(app).delete(recipientPath).set(owner.headers).expect(204);
  await api(app).delete(recipientPath).set(owner.headers).expect(404);
  expect((await grant(path, owner, reader.email).expect(201)).body.recipient.id).toBe(first.body.recipient.id);
  const { body: { asset } } = await upload(path, owner).expect(201);
  const media = root + '/media/' + asset.id;
  const blocks = path + '/blocks';
  await api(app).post(blocks).set(owner.headers).send({ type: 'IMAGE', mediaAssetId: asset.id }).expect(201);
  for (const target of [path, blocks, media, path + '/members', path + '/invitations', path + '/recipients'])
    expect(code(await api(app).get(target).set(reader.headers).expect(404))).toBe('NOT_FOUND');
  expect((await api(app).get(capsules).set(reader.headers).expect(200)).body.counts.shared).toBe(0);
  await api(app).post(blocks).set(reader.headers).send({ type: 'TEXT' }).expect(404);
  await upload(path, reader).expect(404);

  await db.capsule.update({ where: { id }, data: { status: 'SEALED' } });
  expect((await api(app).get(path).set(reader.headers).expect(200)).body.capsule.role).toBe('RECIPIENT');
  expect((await api(app).get(capsules).query({ scope: 'shared' }).set(reader.headers).expect(200)).body.items[0].role).toBe('RECIPIENT');
  for (const target of [blocks, media])
    expect(code(await api(app).get(target).set(reader.headers).expect(403))).toBe('STORY_SEALED');
  await api(app).get(path + '/members').set(reader.headers).expect(403);
  await api(app).get(path + '/recipients').set(owner.headers).expect(200);
  await api(app).post(blocks).set(reader.headers).send({ type: 'TEXT' }).expect(403);

  await db.capsule.update({ where: { id }, data: { status: 'UNLOCKED' } });
  await api(app).get(blocks).set(reader.headers).expect(200);
  await api(app).get(media).set(reader.headers).set('Range', 'bytes=0-1').expect(206);
  await api(app).post(blocks).set(reader.headers).send({ type: 'TEXT' }).expect(403);
  await api(app).delete(path + '/members/me').set(reader.headers).expect(403);
  await db.capsuleRecipient.update({ where: { id: first.body.recipient.id }, data: { status: 'REVOKED' } });
  await api(app).get(path).set(reader.headers).expect(404);
  await api(app).get(media).set(reader.headers).expect(404);
});

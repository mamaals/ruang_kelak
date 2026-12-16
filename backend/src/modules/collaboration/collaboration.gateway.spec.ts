import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { CapsuleLockService } from '../../common/capsule-lock.service';
import { readConfig } from '../../common/config/env';
import { PrismaService } from '../../common/prisma.service';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { MembershipEventsService } from '../sharing/membership-events.service';
import { CollaborationGateway } from './collaboration.gateway';
import { RealtimeEventsService } from './realtime-events.service';
import { YjsDocumentService } from './yjs-document.service';

const id = 'ba0bc824-a3a6-43f4-a484-0e87274f6497';

function fixture(rooms: string[] = [], tokenExp = Date.now() / 1000 + 30) {
  const applyUpdate = jest.fn();
  const events = new RealtimeEventsService();
  const membership = new MembershipEventsService();
  const gateway = new CollaborationGateway({} as PrismaService, {} as CapsuleLockService,
    new CapsuleAuthzService(), { applyUpdate } as unknown as YjsDocumentService, new JwtService(), events, membership,
    readConfig({ JWT_ACCESS_SECRET: randomBytes(32).toString('hex'), REFRESH_TOKEN_PEPPER: randomBytes(32).toString('hex') }));
  const socket = { id: 's1', data: { userId: 'u1', joinedCapsules: new Set(rooms), tokenExp } };
  return { gateway, applyUpdate, membership, events, socket: socket as Parameters<CollaborationGateway['update']>[0] };
}

it('rejects expired and unjoined editors before passing any bytes to persistence', async () => {
  const stale = fixture([id], Date.now() / 1000 - 1);
  const outside = fixture();
  const payload = { capsuleId: id, blockId: id, update: Buffer.from([1]) };
  await expect(stale.gateway.update(stale.socket, payload)).resolves.toMatchObject({ error: { code: 'TOKEN_EXPIRED' } });
  await expect(outside.gateway.update(outside.socket, payload)).resolves.toMatchObject({ error: { code: 'NOT_FOUND' } });
  expect(stale.applyUpdate).not.toHaveBeenCalled();
  expect(outside.applyUpdate).not.toHaveBeenCalled();
});

it('only acknowledges after the persistence service resolves and normalizes UUIDs', async () => {
  const { gateway, socket, applyUpdate } = fixture([id]);
  let commit!: (value: object) => void;
  applyUpdate.mockReturnValueOnce(new Promise(resolve => { commit = resolve; }));
  const update = Buffer.from([1, 2, 3]);
  const acknowledged = jest.fn();
  const result = gateway.update(socket, { capsuleId: id.toUpperCase(), blockId: id.toUpperCase(), update }).then(acknowledged);
  expect(applyUpdate).toHaveBeenCalledWith(id, id, 'u1', update, 's1');
  await Promise.resolve();
  expect(acknowledged).not.toHaveBeenCalled();
  commit({ blockId: id, revision: 1 });
  await result;
  expect(acknowledged).toHaveBeenCalledWith({ ok: true, blockId: id, revision: 1 });
});

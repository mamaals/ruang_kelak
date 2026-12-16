import * as Y from 'yjs';
import { CapsuleLockService } from '../../common/capsule-lock.service';
import { CapsuleAuthzService } from '../capsules/capsule-authz.service';
import { RealtimeEventsService } from './realtime-events.service';
import { MAX_UPDATE_BYTES, YjsDocumentService } from './yjs-document.service';

const withCapsule = jest.fn();
const service = new YjsDocumentService({ withCapsule } as unknown as CapsuleLockService,
  new CapsuleAuthzService(), new RealtimeEventsService());

it('seeds the same plain text and state vector that the client can hydrate', () => {
  const state = service.createInitialState('👩‍🚀\nHello');
  const restored = new Y.Doc();
  Y.applyUpdate(restored, state.yjsState);
  expect(restored.getText('content').toString()).toBe(state.textContent);
  expect(Buffer.from(Y.encodeStateVector(restored))).toEqual(state.stateVector);
  restored.destroy();
});

it('rejects invalid plain text before it can seed a document', () => {
  expect(() => service.createInitialState('hello\u200b')).toThrow('Invalid story text');
  expect(() => service.createInitialState('👋'.repeat(50_001))).toThrow('Invalid story text');
});

it('rejects nonbinary, empty and oversized payloads before acquiring a capsule lock', async () => {
  for (const value of ['bytes', new Uint8Array(0)]) {
    await expect(service.applyUpdate('capsule', 'block', 'user', value, 'socket'))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  }
  await expect(service.applyUpdate('capsule', 'block', 'user', new Uint8Array(MAX_UPDATE_BYTES + 1), 'socket'))
    .rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  expect(withCapsule).not.toHaveBeenCalled();
});

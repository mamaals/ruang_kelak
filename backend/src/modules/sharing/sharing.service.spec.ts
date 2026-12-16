import { MembershipEventsService } from './membership-events.service';

it('dispatches committed membership revocations to registered listeners until they unsubscribe', async () => {
  const events = new MembershipEventsService();
  const listener = jest.fn();
  const unsubscribe = events.onRevoked(listener);
  const event = { userId: 'editor', capsuleId: 'capsule', reason: 'REMOVED' } as const;
  await events.emitRevoked(event);
  expect(listener).toHaveBeenCalledWith(event);
  unsubscribe();
  await events.emitRevoked(event);
  expect(listener).toHaveBeenCalledTimes(1);
});

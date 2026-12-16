import { Injectable } from '@nestjs/common';

type RealtimeEvent = 'block:created' | 'block:updated' | 'blocks:reordered' | 'block:deleted' |
  'capsule:renamed' | 'capsule:deleted' | 'yjs:update' | 'capsule:sealed' | 'capsule:unlocked' |
  'capsule:settingsUpdated' | 'approval:recorded' | 'activity:recorded';
type Payload = { capsuleId: string; actorId: string | null };
type Listener = (event: RealtimeEvent, payload: Payload, exceptSocket?: string) => void | Promise<void>;

@Injectable()
export class RealtimeEventsService {
  private readonly listeners = new Set<Listener>();

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async emit<T extends Payload>(event: RealtimeEvent, payload: T, exceptSocket?: string) {
    await Promise.all([...this.listeners].map(listener => listener(event, payload, exceptSocket)));
  }
}

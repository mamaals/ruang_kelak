import { Injectable } from '@nestjs/common';

type Revocation = { capsuleId: string; userId: string; reason: 'LEFT' | 'REMOVED' };
type Listener = (event: Revocation) => void | Promise<void>;

@Injectable()
export class MembershipEventsService {
  private readonly listeners = new Set<Listener>();

  onRevoked(listener: Listener) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async emitRevoked(event: Revocation) {
    await Promise.all([...this.listeners].map(async listener => listener(event)));
  }
}

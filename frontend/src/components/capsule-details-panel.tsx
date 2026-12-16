import { formatCapsuleDate, openingLabel, type CapsuleDetail } from '@/lib/capsules';
import type { People, Recipient } from '@/lib/sharing';
import { SharingPerson } from './sharing-members-drawer';

export function CapsuleDetailsPanel({ capsule, userId, people, recipients, onSharing, onDelete, busy, onlineUserIds, onSettings }: {
  capsule: CapsuleDetail;
  userId: string;
  onlineUserIds: ReadonlySet<string>;
  people?: People;
  recipients?: Recipient[];
  onSharing: () => void;
  onDelete: () => void;
  onSettings: () => void;
  busy: boolean;
}) {
  return (
    <aside className="editor-details" aria-labelledby="capsule-details-title">
      <h2 id="capsule-details-title">Capsule details</h2>
      <p>{capsule.role === 'OWNER' ? 'Manage your capsule without leaving the story.' : 'View the capsule schedule and access.'}</p>
      <section>
        <h3 className="eyebrow">Schedule</h3>
        <dl>
          <div>
            <dt>Automatic sealing</dt>
            <dd>{capsule.scheduledSealAt ? formatCapsuleDate(capsule.scheduledSealAt) : 'Not scheduled'}</dd>
          </div>
          <div>
            <dt>Opening condition</dt>
            <dd>{capsule.openingSummary.kind === 'UNSET' ? 'Not configured' : openingLabel(capsule.openingSummary)}</dd>
          </div>
        </dl>
        {capsule.capabilities.canManageSettings &&
          <button type="button" className="outline" aria-controls="schedule-settings" onClick={onSettings}>Configure schedule</button>}
      </section>
      {capsule.role !== 'RECIPIENT' && <section>
        <h3 className="eyebrow">People · {capsule.memberCount}</h3>
        {people && <ul className="sharing-list">
          <li className="details-person"><SharingPerson name={people.owner.name} role="OWNER" current={userId === people.owner.id} online={onlineUserIds.has(people.owner.id)} /></li>
          {people.members.map(member => <li key={member.id} className="details-person">
            <SharingPerson name={member.name} role={member.role} current={userId === member.userId} online={onlineUserIds.has(member.userId)} />
          </li>)}
        </ul>}
        <button type="button" className="outline" aria-controls="sharing-members" aria-expanded={false} onClick={onSharing}>
          {capsule.role === 'OWNER' ? 'Manage sharing' : 'View members'}
        </button>
      </section>}
      {capsule.role === 'OWNER' && <section>
        <h3 className="eyebrow">Recipients</h3>
        {recipients && <p className="details-value">{recipients.length ? recipients.length + ' designated' : 'None designated'}</p>}
        <p>Recipients can receive the capsule and read it once it opens.</p>
      </section>}
      {capsule.capabilities.canDelete && <section>
        <button type="button" className="outline danger-action" disabled={busy} onClick={onDelete}>Delete draft</button>
      </section>}
    </aside>
  );
}

import type { User } from '@/lib/api-client';
import { formatCapsuleDate, monogram, openingLabel, type CapsuleDetail } from '@/lib/capsules';

export function CapsuleDetailsPanel({ capsule, user, onDelete, busy }: {
  capsule: CapsuleDetail;
  user: User;
  onDelete: () => void;
  busy: boolean;
}) {
  return (
    <aside className="editor-details" aria-labelledby="capsule-details-title">
      <h2 id="capsule-details-title">Capsule details</h2>
      <p>Manage your capsule without leaving the story.</p>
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
        <button type="button" className="outline" disabled title="Coming in Phase 6">Configure schedule</button>
      </section>
      <section>
        <h3 className="eyebrow">People · 1</h3>
        <div className="details-person">
          <span className="avatar" aria-hidden="true">{monogram(user.name, 'U')}</span>
          <div className="min-w-0"><strong>{user.name} (you)</strong><p>Owner</p></div>
          <span className="capsule-badge" data-status="UNLOCKED" title="Your current session">Online</span>
        </div>
        <button type="button" className="outline" disabled title="Coming in Phase 4">Manage sharing</button>
      </section>
      <section>
        <h3 className="eyebrow">Recipients</h3>
        <p className="details-value">None designated</p>
        <p>Recipients can receive the capsule and read it once it opens.</p>
      </section>
      {capsule.capabilities.canDelete && <section>
        <button type="button" className="outline danger-action" disabled={busy} onClick={onDelete}>Delete draft</button>
      </section>}
    </aside>
  );
}

'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { formatCapsuleDate, roleLabels } from '@/lib/capsules';
import { sharingErrorMessage, type IncomingInvitation } from '@/lib/sharing';
import { useCapsuleRequest } from '@/lib/use-capsule-request';

export function InvitationsPanel({ onResponded }: { onResponded: (accepted: boolean) => void }) {
  const { result, retry } = useCapsuleRequest<{ invitations: IncomingInvitation[] }>('/invitations');
  const { apiFetch } = useAuth();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    setError('');
    setNotice('');
    try {
      await apiFetch('/invitations/' + encodeURIComponent(id) + (accept ? '/accept' : '/decline'), { method: 'POST' });
      if (!accept) setNotice('Invitation declined.');
      retry();
      onResponded(accept);
    } catch (err) {
      setError(sharingErrorMessage(err));
      retry();
    } finally { setBusy(undefined); }
  }

  const invitations = result?.data?.invitations;

  return <section aria-label="Incoming invitations">
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {!result && <p className="empty" role="status">Loading invitations…</p>}
    {result && 'error' in result && <div className="empty">
      <p className="error" role="alert">{sharingErrorMessage(result.error)}</p>
      <button type="button" className="outline" onClick={retry}>Try again</button>
    </div>}
    {invitations?.length === 0 && <p className="empty">No pending invitations.</p>}
    {invitations && <ul className="workspace-invitations">
      {invitations.map(invitation => <li key={invitation.id}>
        <div className="min-w-0">
          <h2>{invitation.capsuleTitle}</h2>
          <p>{invitation.inviter.name} invited you to join as a {roleLabels[invitation.role].toLowerCase()}.</p>
          <p>Expires {formatCapsuleDate(invitation.expiresAt)}</p>
        </div>
        <div className="capsule-actions">
          <button type="button" className="outline" disabled={!!busy} onClick={() => respond(invitation.id, false)}>Decline</button>
          <button type="button" className="button" disabled={!!busy} onClick={() => respond(invitation.id, true)}>Accept</button>
        </div>
      </li>)}
    </ul>}
  </section>;
}

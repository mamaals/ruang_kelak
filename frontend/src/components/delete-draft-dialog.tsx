'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { capsuleErrorMessage, capsuleHref, type CapsuleSummary } from '@/lib/capsules';
import { CapsuleDialog } from './capsule-dialog';

export function DeleteDraftDialog({ capsule, onClose, onDeleted }: {
  capsule: Pick<CapsuleSummary, 'id' | 'title'>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { apiFetch } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await apiFetch<void>(capsuleHref(capsule.id), { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError(capsuleErrorMessage(err));
    } finally { setBusy(false); }
  }

  return (
    <CapsuleDialog title={'Delete draft “' + capsule.title + '”?'}
      description="This draft will be permanently deleted." confirmDelete busy={busy} onClose={onClose}>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="capsule-actions">
        <button className="outline" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="button danger-button" type="button" onClick={remove} disabled={busy}>
          {busy ? 'Deleting…' : 'Delete draft'}
        </button>
      </div>
    </CapsuleDialog>
  );
}

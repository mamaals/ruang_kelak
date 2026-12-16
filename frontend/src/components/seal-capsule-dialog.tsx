'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { lifecycleError, type Settings } from '@/lib/lifecycle';
import { useCapsuleRequest } from '@/lib/use-capsule-request';
import { CapsuleDialog } from './capsule-dialog';

export function SealCapsuleDialog({ path, onClose, onSettings, onSealed }: {
  path: string; onClose: () => void; onSettings: () => void; onSealed: (status: 'SEALED' | 'UNLOCKED') => void;
}) {
  const { apiFetch } = useAuth();
  const settings = useCapsuleRequest<Settings>(path + '/settings');
  const requirements = settings.result?.data?.prerequisites;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function seal() {
    if (busy || !requirements?.readyToSeal) return;
    setBusy(true);
    setError('');
    try {
      const result = await apiFetch<{ status: 'SEALED' | 'UNLOCKED' }>(path + '/seal', { method: 'POST' });
      onSealed(result.status);
    } catch (problem) {
      setError(lifecycleError(problem));
      settings.retry();
    } finally { setBusy(false); }
  }

  return <CapsuleDialog title="Seal this capsule?" description="Sealing stops editing permanently. The story stays locked until the opening conditions are met."
    confirmDelete busy={busy} onClose={onClose}>
    {!settings.result && <p role="status">Checking sealing requirements…</p>}
    {settings.result?.error != null && <p className="error" role="alert">{lifecycleError(settings.result.error)}</p>}
    {requirements?.reason && <p role="status">{requirements.reason}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="capsule-actions">
      <button className="outline" type="button" disabled={busy} onClick={onClose}>Cancel</button>
      {requirements && (!requirements.hasPolicy || !requirements.validElectorate) &&
        <button className="outline" type="button" onClick={onSettings}>Open settings</button>}
      <button className="button" type="button" disabled={busy || !requirements?.readyToSeal} onClick={seal}>
        {busy ? 'Sealing…' : 'Confirm seal'}
      </button>
    </div>
  </CapsuleDialog>;
}

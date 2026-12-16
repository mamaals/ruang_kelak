'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { capsuleHref, type CapsuleResponse } from '@/lib/capsules';
import { CapsuleDialog } from './capsule-dialog';
import { CapsuleNameForm } from './capsule-name-form';

export function CreateCapsuleModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { apiFetch } = useAuth();
  const [busy, setBusy] = useState(false);

  async function create(title: string) {
    setBusy(true);
    try {
      const { capsule } = await apiFetch<CapsuleResponse>('/capsules', { method: 'POST', body: JSON.stringify({ title }) });
      onClose();
      router.push(capsuleHref(capsule.id));
    } finally { setBusy(false); }
  }

  return (
    <CapsuleDialog title="Create a capsule" showClose busy={busy} onClose={onClose}>
      <CapsuleNameForm submitLabel="Create capsule" busy={busy} onCancel={onClose} onSave={create} />
    </CapsuleDialog>
  );
}

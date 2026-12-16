'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { CapsuleDetailsPanel } from '@/components/capsule-details-panel';
import { CapsuleEditorShell } from '@/components/capsule-editor-shell';
import { CapsuleNameForm } from '@/components/capsule-name-form';
import { DeleteDraftDialog } from '@/components/delete-draft-dialog';
import { ProtectedPage } from '@/components/protected-page';
import { ApiError, type User } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { capsuleErrorMessage, capsuleHref, statusLabels, type CapsuleDetail, type CapsuleResponse } from '@/lib/capsules';
import { useCapsuleRequest } from '@/lib/use-capsule-request';

export default function CapsulePage() {
  const { capsuleId } = useParams<{ capsuleId: string }>();
  return <ProtectedPage>{user => <Capsule key={user.id + '/' + capsuleId} user={user} id={capsuleId} />}</ProtectedPage>;
}

function Capsule({ user, id }: { user: User; id: string }) {
  const router = useRouter();
  const { apiFetch } = useAuth();
  const path = capsuleHref(id);
  const { result, retry } = useCapsuleRequest<CapsuleResponse>(path);
  const [updated, setUpdated] = useState<CapsuleDetail>();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const capsule = updated ?? result?.data?.capsule;

  async function rename(title: string) {
    setBusy(true);
    try {
      const response = await apiFetch<CapsuleResponse>(path, { method: 'PATCH', body: JSON.stringify({ title }) });
      setUpdated(response.capsule);
      setEditing(false);
    } finally { setBusy(false); }
  }

  if (!capsule) {
    const error = result?.error;
    const unavailable = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <main className="editor-fallback">
        <Link href="/workspace" className="back-link">← Back to all capsules</Link>
        {!result ? <p className="empty" role="status">Loading capsule…</p>
          : unavailable ? <h1>Capsule not found or you do not have access.</h1>
          : <div className="empty">
            <p className="error" role="alert">{capsuleErrorMessage(error)}</p>
            <button className="outline" onClick={retry}>Try again</button>
          </div>}
      </main>
    );
  }

  return (
    <>
      <CapsuleEditorShell capsule={capsule} user={user} editing={editing} busy={busy}
        details={<CapsuleDetailsPanel capsule={capsule} user={user} busy={busy} onDelete={() => setConfirming(true)} />}>
        <header className="story-heading">
          <h1>{capsule.title}</h1>
          {capsule.capabilities.canRename && !editing && <button className="outline" onClick={() => setEditing(true)}>Rename</button>}
        </header>
        {editing && <CapsuleNameForm initialTitle={capsule.title} submitLabel="Save name" busy={busy}
          onCancel={() => setEditing(false)} onSave={rename} />}
        <div className="story-subtitle">
          <p>{capsule.status === 'DRAFT' ? 'Your story begins here.' : 'This capsule is read-only.'}</p>
          <span>{capsule.status === 'DRAFT' ? 'Editing draft' : statusLabels[capsule.status]}</span>
        </div>
        <section className="story-canvas">
          <h2>{capsule.status === 'DRAFT' ? 'Every story starts somewhere.' : 'No story blocks yet.'}</h2>
          {capsule.capabilities.canEditStory && <>
            <p>Write a letter, add a photograph, or save a voice or video.</p>
            <small>Choose a memory block below to begin.</small>
          </>}
        </section>
        {capsule.capabilities.canEditStory && <div className="add-blocks" aria-label="Add block">
          <span>Add block</span>
          <div className="block-buttons">
            {['Text', 'Image', 'Audio', 'Video'].map(type => (
              <button type="button" className="outline" key={type} disabled title="Story blocks launch in Phase 3">+ {type}</button>
            ))}
          </div>
          <small>Story blocks launch in Phase 3</small>
        </div>}
      </CapsuleEditorShell>
      {confirming && <DeleteDraftDialog capsule={capsule} onClose={() => setConfirming(false)}
        onDeleted={() => { setConfirming(false); router.replace('/workspace'); }} />}
    </>
  );
}

'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { CapsuleDetailsPanel } from '@/components/capsule-details-panel';
import { CapsuleEditorShell } from '@/components/capsule-editor-shell';
import { CapsuleNameForm } from '@/components/capsule-name-form';
import { DeleteDraftDialog } from '@/components/delete-draft-dialog';
import { ProtectedPage } from '@/components/protected-page';
import { SharingMembersDrawer } from '@/components/sharing-members-drawer';
import { StoryEditor } from '@/components/story-editor';
import { storyErrorMessage, type StoryBlock, type StoryResponse } from '@/lib/blocks';
import { ApiError, type User } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { capsuleErrorMessage, capsuleHref, statusLabels, type CapsuleDetail, type CapsuleResponse } from '@/lib/capsules';
import type { OutgoingInvitation, People, Recipient } from '@/lib/sharing';
import { useCapsuleRequest } from '@/lib/use-capsule-request';
import { useCapsuleRealtime } from '@/lib/use-capsule-realtime';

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
  const [sharingOpen, setSharingOpen] = useState(false);
  const [textSaving, setTextSaving] = useState(false);
  const [accessMessage, setAccessMessage] = useState('');
  const sharingTrigger = useRef<HTMLElement | null>(null);
  const loadedCapsule = updated ?? result?.data?.capsule;
  const canSeeMembers = !accessMessage && !!loadedCapsule && loadedCapsule.role !== 'RECIPIENT';
  const owner = !accessMessage && loadedCapsule?.role === 'OWNER';
  const people = useCapsuleRequest<People>(canSeeMembers ? path + '/members' : null);
  const recipients = useCapsuleRequest<{ recipients: Recipient[] }>(owner ? path + '/recipients' : null);
  const invitations = useCapsuleRequest<{ invitations: OutgoingInvitation[] }>(owner && sharingOpen ? path + '/invitations' : null);
  const capsule = loadedCapsule && people.result?.data
    ? { ...loadedCapsule, memberCount: 1 + people.result.data.members.length }
    : loadedCapsule;

  function openSharing() {
    if (!sharingOpen && document.activeElement instanceof HTMLElement) sharingTrigger.current = document.activeElement;
    setSharingOpen(true);
  }

  function closeSharing() {
    setSharingOpen(false);
    requestAnimationFrame(() => {
      const trigger = sharingTrigger.current;
      (trigger?.isConnected ? trigger : document.getElementById('editor-members'))?.focus();
    });
  }

  function refreshSharing() {
    people.retry();
    recipients.retry();
    invitations.retry();
  }
  const canReadStory = !accessMessage && (capsule?.status === 'UNLOCKED' || (capsule?.status === 'DRAFT' && capsule.role !== 'RECIPIENT'));
  const { result: story, retry: retryStory } = useCapsuleRequest<StoryResponse>(canReadStory ? path + '/blocks' : null);
  const [storyChanges, setStoryChanges] = useState<StoryBlock[]>();
  const blocks = canReadStory ? storyChanges ?? story?.data?.blocks ?? [] : [];

  function changeBlocks(change: (current: StoryBlock[]) => StoryBlock[]) {
    setStoryChanges(current => change(current ?? story?.data?.blocks ?? []));
  }

  async function reconcile(signal: AbortSignal) {
    const { capsule: next } = await apiFetch<CapsuleResponse>(path, { signal });
    const nextStory = next.status === 'SEALED' ? null : await apiFetch<StoryResponse>(path + '/blocks', { signal });
    if (signal.aborted) return;
    setUpdated(next);
    setStoryChanges(nextStory?.blocks ?? []);
  }

  const realtime = useCapsuleRealtime(capsule && !accessMessage ? id : null, {
    onBlocks: changeBlocks,
    onRename: (title, updatedAt) => setUpdated(current => current ? { ...current, title, updatedAt } : current),
    onAccessLost: message => {
      setAccessMessage(message);
      setUpdated(undefined);
      setStoryChanges(undefined);
    },
    onPresenceChange: () => {
      if (canSeeMembers) people.retry();
      if (owner && sharingOpen) invitations.retry();
    },
    reconcile,
  });

  const onlineUserIds = new Set(realtime.onlineUsers.map(member => member.userId));

  async function rename(title: string) {
    setBusy(true);
    try {
      const response = await apiFetch<CapsuleResponse>(path, { method: 'PATCH', body: JSON.stringify({ title }) });
      if (realtime.shouldApplyLocal()) setUpdated(response.capsule);
      setEditing(false);
    } finally { setBusy(false); }
  }

  if (accessMessage) return <main className="editor-fallback">
    <Link href="/workspace" className="back-link">Back to all capsules</Link>
    <p role="alert">{accessMessage}</p>
  </main>;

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
      <CapsuleEditorShell capsule={capsule} editing={editing} busy={busy || textSaving} blocks={blocks}
        onlineUsers={realtime.onlineUsers} connected={realtime.connected}
        sharingOpen={sharingOpen} onSharing={openSharing} onStory={() => setSharingOpen(false)}
        details={sharingOpen && canSeeMembers ? <SharingMembersDrawer path={path} capsule={capsule} user={user}
          onlineUserIds={onlineUserIds} people={people.result?.data} invitations={invitations.result?.data?.invitations} recipients={recipients.result?.data?.recipients}
          loadError={people.result?.error ?? invitations.result?.error ?? recipients.result?.error}
          onClose={closeSharing} onChange={refreshSharing} onLeave={() => router.replace('/workspace')} />
          : <CapsuleDetailsPanel capsule={capsule} userId={user.id} onlineUserIds={onlineUserIds} people={people.result?.data} recipients={recipients.result?.data?.recipients}
            busy={busy || textSaving} onSharing={openSharing} onDelete={() => setConfirming(true)} />}>
        <header className="story-heading">
          <h1>{capsule.title}</h1>
          {capsule.capabilities.canRename && !editing && <button className="outline" onClick={() => setEditing(true)}>Rename</button>}
        </header>
        {editing && <CapsuleNameForm initialTitle={capsule.title} submitLabel="Save name" busy={busy}
          onCancel={() => setEditing(false)} onSave={rename} />}
        <div className="story-subtitle">
          <p>{blocks.length ? 'One shared story · ' + capsule.memberCount + (capsule.memberCount === 1 ? ' member · ' : ' members · ') + blocks.length + (blocks.length === 1 ? ' memory block' : ' memory blocks')
            : capsule.status === 'DRAFT' ? 'Your story begins here.' : 'This capsule is read-only.'}</p>
          <span>{capsule.status === 'DRAFT' ? 'Editing draft' : statusLabels[capsule.status]}</span>
        </div>
        {!canReadStory ? <section className="story-canvas">
          <h2>{capsule.status === 'SEALED' ? 'This story is sealed.' : 'This story is not available.'}</h2>
          {capsule.status === 'SEALED' && <p>This capsule is sealed. Its story will be readable once opening conditions are met.</p>}
        </section> : story && 'error' in story ? <section className="empty">
          <p role="alert" className="error">{storyErrorMessage(story.error)}</p>
          <button className="outline" type="button" onClick={retryStory}>Try again</button>
        </section> : !story?.data ? <p className="empty" role="status">Loading story…</p>
          : <StoryEditor capsulePath={path} editable={capsule.capabilities.canEditStory} blocks={blocks} onBlocks={changeBlocks}
            realtime={realtime} textSaving={textSaving} onTextSaving={setTextSaving} />}
      </CapsuleEditorShell>
      {confirming && <DeleteDraftDialog capsule={capsule} onClose={() => setConfirming(false)}
        onDeleted={() => { setConfirming(false); router.replace('/workspace'); }} />}
    </>
  );
}

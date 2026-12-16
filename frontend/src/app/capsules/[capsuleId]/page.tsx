'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ActivityHistoryDrawer } from '@/components/activity-history-drawer';
import { OpeningRitual } from '@/components/opening-ritual';
import { CapsuleDetailsPanel } from '@/components/capsule-details-panel';
import { CapsuleEditorShell } from '@/components/capsule-editor-shell';
import { CapsuleNameForm } from '@/components/capsule-name-form';
import { DeleteDraftDialog } from '@/components/delete-draft-dialog';
import { ProtectedPage } from '@/components/protected-page';
import { ScheduleSettingsDrawer } from '@/components/schedule-settings-drawer';
import { SealCapsuleDialog } from '@/components/seal-capsule-dialog';
import { SealedStatusPanel } from '@/components/sealed-status-panel';
import { SharingMembersDrawer } from '@/components/sharing-members-drawer';
import { StoryEditor } from '@/components/story-editor';
import { storyErrorMessage, type StoryBlock, type StoryResponse } from '@/lib/blocks';
import { ApiError, type User } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { capsuleErrorMessage, capsuleHref, statusLabels, type CapsuleDetail, type CapsuleResponse } from '@/lib/capsules';
import { hasSeenOpeningRitual, markOpeningRitualSeen } from '@/lib/opening-ritual';
import type { Settings } from '@/lib/lifecycle';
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
  const [panel, setPanel] = useState<'details' | 'sharing' | 'settings' | 'activity'>('details');
  const [activityRevision, setActivityRevision] = useState(0);
  const [openingSeen, setOpeningSeen] = useState(() => hasSeenOpeningRitual(user.id, id));
  const [sealOpen, setSealOpen] = useState(false);
  const lifecycleRequest = useRef<AbortController | null>(null);
  const panelTrigger = useRef<HTMLElement | null>(null);
  const sharingOpen = panel === 'sharing';
  const settingsOpen = panel === 'settings';
  const activityOpen = panel === 'activity';
  useEffect(() => () => lifecycleRequest.current?.abort(), []);
  const [textSaving, setTextSaving] = useState(false);
  const [accessMessage, setAccessMessage] = useState('');
  const loadedCapsule = updated ?? result?.data?.capsule;
  const canSeeMembers = !accessMessage && !!loadedCapsule && loadedCapsule.role !== 'RECIPIENT';
  const owner = !accessMessage && loadedCapsule?.role === 'OWNER';
  const people = useCapsuleRequest<People>(canSeeMembers ? path + '/members' : null);
  const recipients = useCapsuleRequest<{ recipients: Recipient[] }>(owner ? path + '/recipients' : null);
  const invitations = useCapsuleRequest<{ invitations: OutgoingInvitation[] }>(owner && sharingOpen ? path + '/invitations' : null);
  const capsule = loadedCapsule && people.result?.data
    ? { ...loadedCapsule, memberCount: 1 + people.result.data.members.length }
    : loadedCapsule;

  function openPanel(next: 'sharing' | 'settings' | 'activity') {
    if (panel !== next && document.activeElement instanceof HTMLElement) panelTrigger.current = document.activeElement;
    setPanel(next);
  }

  function closePanel() {
    setPanel('details');
    requestAnimationFrame(() => {
      const trigger = panelTrigger.current;
      const fallback = document.getElementById(panel === 'sharing' ? 'editor-members' : panel === 'activity' ? 'editor-activity' : 'editor-settings');
      (trigger?.isConnected ? trigger : fallback)?.focus();
    });
  }

  function refreshSharing() {
    people.retry();
    recipients.retry();
    invitations.retry();
  }
  const needsOpening = capsule?.status === 'UNLOCKED' && !openingSeen;
  const canReadStory = !accessMessage && !needsOpening && (capsule?.status === 'UNLOCKED' || (capsule?.status === 'DRAFT' && capsule.role !== 'RECIPIENT'));
  const { result: story, retry: retryStory } = useCapsuleRequest<StoryResponse>(canReadStory ? path + '/blocks' : null);
  const [storyChanges, setStoryChanges] = useState<StoryBlock[]>();
  const progress = useCapsuleRequest<Settings>(capsule?.status === 'SEALED' && !accessMessage ? path + '/settings' : null);
  const blocks = canReadStory ? storyChanges ?? story?.data?.blocks ?? [] : [];

  function changeBlocks(change: (current: StoryBlock[]) => StoryBlock[]) {
    setStoryChanges(current => change(current ?? story?.data?.blocks ?? []));
    if (capsule?.lastSealError) refreshLifecycle();
  }

  async function reconcile(signal: AbortSignal) {
    const { capsule: next } = await apiFetch<CapsuleResponse>(path, { signal });
    const nextStory = next.status === 'SEALED' || (next.status === 'UNLOCKED' && !hasSeenOpeningRitual(user.id, id))
      ? null : await apiFetch<StoryResponse>(path + '/blocks', { signal });
    if (signal.aborted) return;
    setUpdated(next);
    setStoryChanges(nextStory?.blocks);
    setActivityRevision(value => value + 1);
    if (next.status === 'SEALED') progress.retry();
  }

  function refreshLifecycle(status?: 'SEALED' | 'UNLOCKED') {
    if (status) {
      setEditing(false);
      setPanel(current => current === 'activity' ? current : 'details');
      setSealOpen(false);
      setStoryChanges(undefined);
      setUpdated(current => {
        const previous = current ?? capsule;
        if (!previous || previous.status === 'UNLOCKED') return previous;
        return { ...previous, status,
          capabilities: { canRename: false, canDelete: false, canManageSettings: false, canManageSharing: false,
            canEditStory: false, canLeave: false, canViewActivity: status === 'UNLOCKED' || previous.role !== 'RECIPIENT' } };
      });
      if (status === 'UNLOCKED') retryStory();
    }
    if (!status || status === 'SEALED') progress.retry();

    lifecycleRequest.current?.abort();
    const controller = new AbortController();
    lifecycleRequest.current = controller;
    void apiFetch<CapsuleResponse>(path, { signal: controller.signal }).then(({ capsule: next }) => {
      if (!controller.signal.aborted) setUpdated(next);
    }).catch(() => {
      // A reconnect refreshes metadata again. Any committed read-only state remains enforced locally.
    });
  }

  function openStory() {
    markOpeningRitualSeen(user.id, id);
    setOpeningSeen(true);
    requestAnimationFrame(() => document.getElementById('capsule-story-title')?.focus());
  }

  const realtime = useCapsuleRealtime(capsule && !accessMessage ? id : null, {
    onBlocks: changeBlocks,
    onActivity: () => setActivityRevision(value => value + 1),
    onLifecycle: refreshLifecycle,
    onRename: (title, updatedAt) => setUpdated(current => current ? { ...current, title, updatedAt } : current),
    onAccessLost: message => {
      lifecycleRequest.current?.abort();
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
      if (realtime.shouldApplyLocal()) {
        setUpdated(response.capsule);
        setActivityRevision(value => value + 1);
      }
      setEditing(false);
    } finally { setBusy(false); }
  }

  if (accessMessage) return <main className="editor-fallback">
    <Link href="/workspace" className="back-link">Back to all capsules</Link>
    <p role="alert">{accessMessage}</p>
  </main>;

  if (!capsule) {
    const error = result?.error;
    const denied = error instanceof ApiError && error.status === 403;
    const unavailable = error instanceof ApiError && (error.status === 404 || error.status === 400);
    return (
      <main className="editor-fallback">
        <Link href="/workspace" className="back-link">← Back to all capsules</Link>
        {!result ? <p className="empty" role="status">Loading capsule…</p>
          : denied ? <h1>You do not have permission to view this capsule.</h1>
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
        sharingOpen={sharingOpen} onSharing={() => openPanel('sharing')} onStory={() => setPanel('details')}
        settingsOpen={settingsOpen} onSettings={() => openPanel('settings')} onSeal={() => setSealOpen(true)}
        activityOpen={activityOpen} onActivity={() => openPanel('activity')}
        details={activityOpen && capsule.capabilities.canViewActivity
          ? <ActivityHistoryDrawer path={path} revision={activityRevision} onClose={closePanel} />
          : settingsOpen && capsule.capabilities.canManageSettings
          ? <ScheduleSettingsDrawer path={path} onClose={closePanel} onSaved={() => refreshLifecycle()} />
          : sharingOpen && canSeeMembers ? <SharingMembersDrawer path={path} capsule={capsule} user={user}
          onlineUserIds={onlineUserIds} people={people.result?.data} invitations={invitations.result?.data?.invitations} recipients={recipients.result?.data?.recipients}
          loadError={people.result?.error ?? invitations.result?.error ?? recipients.result?.error}
          onClose={closePanel} onChange={refreshSharing} onLeave={() => router.replace('/workspace')} />
          : <CapsuleDetailsPanel capsule={capsule} userId={user.id} onlineUserIds={onlineUserIds} people={people.result?.data} recipients={recipients.result?.data?.recipients}
            busy={busy || textSaving} onSharing={() => openPanel('sharing')} onSettings={() => openPanel('settings')} onDelete={() => setConfirming(true)} />}>
        {needsOpening ? <OpeningRitual title={capsule.title} unlockedAt={capsule.unlockedAt} onOpen={openStory} /> : <>
        <header className="story-heading">
          <h1 id="capsule-story-title" tabIndex={-1}>{capsule.title}</h1>
          {capsule.capabilities.canRename && !editing && <button className="outline" onClick={() => setEditing(true)}>Rename</button>}
        </header>
        {capsule.capabilities.canManageSettings && capsule.lastSealError && <div className="schedule-warning" role="alert">
          <p>Automatic sealing could not run. {capsule.lastSealError}</p>
          <button className="text-action" type="button" onClick={() => openPanel('settings')}>Open settings</button>
          {blocks.length === 0 && <Link className="text-action" href="#capsule-add-block">Add block</Link>}
        </div>}
        {editing && <CapsuleNameForm initialTitle={capsule.title} submitLabel="Save name" busy={busy}
          onCancel={() => setEditing(false)} onSave={rename} />}
        <div className="story-subtitle">
          <p>{blocks.length ? 'One shared story · ' + capsule.memberCount + (capsule.memberCount === 1 ? ' member · ' : ' members · ') + blocks.length + (blocks.length === 1 ? ' memory block' : ' memory blocks')
            : capsule.status === 'DRAFT' ? 'Your story begins here.' : 'This capsule is read-only.'}</p>
          <span>{capsule.status === 'DRAFT' ? 'Editing draft' : statusLabels[capsule.status]}</span>
        </div>
        {capsule.status === 'SEALED' ? <SealedStatusPanel path={path} settings={progress.result?.data}
          loadError={progress.result?.error} retry={progress.retry}
          onApproved={unlocked => refreshLifecycle(unlocked ? 'UNLOCKED' : undefined)} />
          : !canReadStory ? <section className="story-canvas"><h2>This story is not available.</h2></section>
          : storyChanges === undefined && story && 'error' in story ? <section className="empty">
          <p role="alert" className="error">{storyErrorMessage(story.error)}</p>
          <button className="outline" type="button" onClick={retryStory}>Try again</button>
        </section> : storyChanges === undefined && !story?.data ? <p className="empty" role="status">Loading story…</p>
          : <StoryEditor capsulePath={path} editable={capsule.capabilities.canEditStory} blocks={blocks} onBlocks={changeBlocks}
            realtime={realtime} textSaving={textSaving} onTextSaving={setTextSaving} />}
        </>}
      </CapsuleEditorShell>
      {sealOpen && capsule.capabilities.canManageSettings && <SealCapsuleDialog path={path} onClose={() => setSealOpen(false)}
        onSettings={() => { setSealOpen(false); openPanel('settings'); }} onSealed={refreshLifecycle} />}
      {confirming && capsule.capabilities.canDelete && <DeleteDraftDialog capsule={capsule} onClose={() => setConfirming(false)}
        onDeleted={() => { setConfirming(false); router.replace('/workspace'); }} />}
    </>
  );
}

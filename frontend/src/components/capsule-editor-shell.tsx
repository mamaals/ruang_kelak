import Link from 'next/link';
import type { ReactNode } from 'react';
import type { User } from '@/lib/api-client';
import { monogram, type CapsuleDetail } from '@/lib/capsules';
import { BrandWordmark } from './brand-wordmark';
import { CapsuleStatusBadge } from './capsule-status-badge';
import { StoryOutline } from './story-outline';
import type { StoryBlock } from '@/lib/blocks';

const upcomingViews = [
  { label: 'Settings', phase: 6 },
  { label: 'Activity history', phase: 7 },
];

export function CapsuleEditorShell({ capsule, user, editing, busy, children, details, blocks, sharingOpen, onSharing, onStory }: {
  capsule: CapsuleDetail;
  user: User;
  editing: boolean;
  busy: boolean;
  children: ReactNode;
  details: ReactNode;
  blocks: StoryBlock[];
  sharingOpen: boolean;
  onSharing: () => void;
  onStory: () => void;
}) {
  const canEdit = capsule.capabilities.canEditStory;

  return (
    <div className="capsule-editor">
      <header className="editor-header">
        <BrandWordmark workspace />
        <nav className="editor-breadcrumb" aria-label="Breadcrumb">
          <Link className="editor-breadcrumb-link" href="/workspace">← All capsules</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="editor-crumb">{capsule.title}</span>
          <CapsuleStatusBadge status={capsule.status} uppercase />
        </nav>
        <div className="editor-top-actions">
          <span role="status" className="editor-save-status">
            {!canEdit ? 'Read-only' : busy ? 'Saving changes…' : editing ? 'Editing name' : '✓ All changes saved'}
          </span>
          <span className="avatar" aria-label={user.name}>{monogram(user.name, 'U')}</span>
          {capsule.capabilities.canManageSharing &&
            <button className="outline" type="button" aria-controls="sharing-members" aria-expanded={sharingOpen}
              onClick={onSharing}>Invite people</button>}
          {capsule.capabilities.canManageSettings &&
            <button className="button" disabled title="Sealing arrives in Phase 6">Seal capsule</button>}
        </div>
      </header>
      <div className="editor-grid">
        <aside className="editor-rail">
          <nav aria-label="In this capsule">
            <h2 className="eyebrow">In this capsule</h2>
            <Link className="sidebar-view" href="#capsule-story" aria-current={sharingOpen ? undefined : 'location'} onClick={onStory}>Story</Link>
            {capsule.role !== 'RECIPIENT' && <button id="editor-members" type="button" className="sidebar-view"
              aria-current={sharingOpen ? 'location' : undefined} aria-controls="sharing-members" aria-expanded={sharingOpen}
              onClick={onSharing}>Members</button>}
            {upcomingViews.map(({ label, phase }) => (
              <button type="button" key={label} className="sidebar-view" disabled title={'Coming in Phase ' + phase}>
                <span>{label}</span><small>Phase {phase}</small>
              </button>
            ))}
          </nav>
          <StoryOutline blocks={blocks} sealed={capsule.status === 'SEALED'} />
          <section className="editor-note">
            <h2>One shared story.</h2>
            <p>Everyone with editing access can arrange the memories together.</p>
          </section>
        </aside>
        <main id="capsule-story" className="editor-main">{children}</main>
        {details}
      </div>
    </div>
  );
}

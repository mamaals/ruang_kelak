'use client';

import { useId, useState } from 'react';
import { errorMessage, type User } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { monogram, scopeLabels, type CapsuleCounts, type CapsuleScope } from '@/lib/capsules';
import { BrandWordmark } from './brand-wordmark';

export type WorkspaceView = CapsuleScope | 'invitations';
const views = { ...scopeLabels, invitations: 'Invitations' } as const;

export function WorkspaceSidebar({ user, view, counts, onView }: {
  user: User;
  view: WorkspaceView;
  counts?: CapsuleCounts;
  onView: (view: WorkspaceView) => void;
}) {
  const { logout } = useAuth();
  const countId = useId();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');

  async function leave() {
    setLeaving(true);
    setError('');
    try { await logout(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setLeaving(false); }
  }

  return (
    <aside className="workspace-sidebar">
      <BrandWordmark workspace />
      <div className="sidebar-groups">
        <nav className="workspace-views" aria-label="Workspace">
          <h2 className="eyebrow">Workspace</h2>
          {(Object.keys(views) as WorkspaceView[]).map(key => (
            <button key={key} type="button" className="sidebar-view" aria-current={view === key ? 'page' : undefined}
              aria-describedby={countId + key} aria-label={views[key]} onClick={() => onView(key)}>
              <span>{views[key]}</span><span id={countId + key} className="sidebar-count">{counts?.[key] ?? '—'}</span>
            </button>
          ))}
        </nav>
        <section className="account-actions" aria-label="Account">
          <h2 className="eyebrow">Account</h2>
          <button type="button" className="sidebar-view" disabled title="Account settings arrive in Phase 3+">
            <span>Settings</span><small>Phase 3+</small>
          </button>
          <button className="sidebar-view" type="button" onClick={leave} disabled={leaving}>
            {leaving ? 'Signing out…' : 'Sign out'}
          </button>
          {error && <p role="alert" className="error">{error}</p>}
        </section>
      </div>
      <div className="user-badge" title={user.email}>
        <span className="avatar" aria-hidden="true">{monogram(user.name, 'U')}</span>
        <div className="min-w-0"><strong>{user.name}</strong><p>Personal workspace</p><span className="sr-only">{user.email}</span></div>
      </div>
    </aside>
  );
}

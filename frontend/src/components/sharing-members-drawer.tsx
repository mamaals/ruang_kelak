'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { User } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { monogram, roleLabels, type CapsuleDetail } from '@/lib/capsules';
import { sharingErrorMessage, type OutgoingInvitation, type People, type Recipient } from '@/lib/sharing';
import { CapsuleDialog } from './capsule-dialog';

type SharingAction = { path: string; title: string; description: string; label: string; leave?: boolean };

export function SharingPerson({ name, role, current, online }: { name: string; role: 'OWNER' | 'COLLABORATOR'; current: boolean; online: boolean }) {
  return <>
    <span className="avatar" aria-hidden="true">{monogram(name, 'U')}</span>
    <div className="min-w-0"><strong>{name}{current ? ' (you)' : ''}</strong><p>{roleLabels[role]}</p></div>
    {online && <span className="capsule-badge" data-status="UNLOCKED">Online</span>}
  </>;
}

export function SharingMembersDrawer({ path, capsule, user, people, invitations, recipients, loadError, onClose, onChange, onLeave, onlineUserIds }: {
  path: string;
  capsule: CapsuleDetail;
  user: User;
  onlineUserIds: ReadonlySet<string>;
  people?: People;
  invitations?: OutgoingInvitation[];
  recipients?: Recipient[];
  loadError?: unknown;
  onClose: () => void;
  onChange: () => void;
  onLeave: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { apiFetch } = useAuth();
  const [addingRecipient, setAddingRecipient] = useState(false);
  const [menu, setMenu] = useState<string>();
  const [action, setAction] = useState<SharingAction>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const editable = capsule.capabilities.canManageSharing;
  const owner = capsule.role === 'OWNER';

  useEffect(() => { heading.current?.focus(); }, []);

  function confirm(next: SharingAction) {
    setMenu(undefined);
    setActionError('');
    setMessage('');
    setAction(next);
  }

  async function remove() {
    if (!action) return;
    setBusy(true);
    setActionError('');
    try {
      await apiFetch(path + '/' + action.path, { method: 'DELETE' });
      setAction(undefined);
      if (action.leave) onLeave();
      else onChange();
    } catch (error) { setActionError(sharingErrorMessage(error)); }
    finally { setBusy(false); }
  }

  return <aside id="sharing-members" className="editor-details sharing-drawer" aria-labelledby="sharing-title"
    onKeyDown={event => { if (event.key === 'Escape' && !action) { event.stopPropagation(); onClose(); } }}>
    <header className="sharing-header">
      <h2 id="sharing-title" ref={heading} tabIndex={-1}>Sharing &amp; members</h2>
      <button type="button" className="text-action sharing-close" aria-label="Close sharing and members" onClick={onClose}>×</button>
    </header>
    <p>{owner ? 'Invite people to write this story together or designate who receives it.' : 'See who can write this story with you.'}</p>
    {loadError !== undefined && <div className="sharing-error">
      <p className="error" role="alert">{sharingErrorMessage(loadError)}</p>
      <button className="outline" type="button" onClick={onChange}>Try again</button>
    </div>}
    {editable && <section>
      <h3 className="eyebrow">Invite a collaborator</h3>
      <SharingEmailForm label="Email address" submit="Send invitation" disabled={busy}
        onSubmit={async email => {
          setMessage('');
          await apiFetch(path + '/invitations', { method: 'POST', body: JSON.stringify({ email }) });
          setMessage('Invitation sent.');
          onChange();
        }} />
      <p className="sharing-help">Collaborators can add, edit, delete, and reorder all draft blocks.</p>
      {message && <p role="status">{message}</p>}
    </section>}
    <section>
      <h3 className="eyebrow">Active members · {capsule.memberCount}</h3>
      {!people && loadError === undefined && <p role="status">Loading members…</p>}
      {people && <ul className="sharing-list">
        <li className="details-person"><SharingPerson name={people.owner.name} role="OWNER" current={user.id === people.owner.id} online={onlineUserIds.has(people.owner.id)} /></li>
        {people.members.map(member => <li className="details-person" key={member.id}>
          <SharingPerson name={member.name} role={member.role} current={user.id === member.userId} online={onlineUserIds.has(member.userId)} />
          {editable && <div className="sharing-person-actions">
            <button type="button" className="text-action" aria-label={'Actions for ' + member.name}
              aria-expanded={menu === member.id} onClick={() => setMenu(menu === member.id ? undefined : member.id)}>…</button>
            {menu === member.id && <button type="button" className="outline" onClick={() => confirm({
              path: 'members/' + encodeURIComponent(member.id), title: 'Remove collaborator?', label: 'Remove collaborator',
              description: member.name + ' will lose access to the draft. Their blocks will stay in the story.',
            })}>Remove collaborator</button>}
          </div>}
        </li>)}
      </ul>}
      {capsule.capabilities.canLeave && <button type="button" className="outline danger-action" onClick={() => confirm({
        path: 'members/me', title: 'Leave this capsule?', label: 'Leave capsule', leave: true,
        description: 'You will lose access to the draft. Your blocks will stay in the story.',
      })}>Leave capsule</button>}
    </section>
    {owner && <>
      <section>
        <h3 className="eyebrow">Pending invitations</h3>
        {invitations?.length === 0 && <p>No pending invitations.</p>}
        {invitations && <ul className="sharing-list">
          {invitations.map(invitation => <li className="sharing-entry" key={invitation.id}>
            <p>{invitation.email}</p><span className="capsule-badge" data-status="SEALED">Pending</span>
            {editable && <button type="button" className="text-action" aria-label={'Revoke invitation for ' + invitation.email}
              onClick={() => confirm({
                path: 'invitations/' + encodeURIComponent(invitation.id), title: 'Revoke invitation?', label: 'Revoke invitation',
                description: invitation.email + ' will no longer be able to accept this invitation.',
              })}>Revoke</button>}
          </li>)}
        </ul>}
      </section>
      <section>
        <h3 className="eyebrow">Recipients</h3>
        {recipients?.length === 0 && <p>None designated. Recipients do not have editing rights.</p>}
        {recipients && <ul className="sharing-list">
          {recipients.map(recipient => <li className="sharing-entry" key={recipient.id}>
            <div className="min-w-0">{recipient.name && <strong>{recipient.name}</strong>}<p>{recipient.email}</p></div>
            {editable && <button type="button" className="text-action" aria-label={'Remove recipient ' + recipient.email}
              onClick={() => confirm({
                path: 'recipients/' + encodeURIComponent(recipient.id), title: 'Remove recipient?', label: 'Remove recipient',
                description: recipient.email + ' will no longer receive this capsule.',
              })}>Remove</button>}
          </li>)}
        </ul>}
        {editable && (addingRecipient ? <SharingEmailForm label="Recipient email" submit="Add recipient" disabled={busy}
          onCancel={() => setAddingRecipient(false)}
          onSubmit={async email => {
            await apiFetch(path + '/recipients', { method: 'POST', body: JSON.stringify({ email }) });
            setAddingRecipient(false);
            onChange();
          }} /> : <button type="button" className="outline" onClick={() => setAddingRecipient(true)}>+ Add recipient</button>)}
      </section>
    </>}
    {action && <CapsuleDialog title={action.title} description={action.description} confirmDelete busy={busy}
      onClose={() => setAction(undefined)}>
      {actionError && <p className="error" role="alert">{actionError}</p>}
      <div className="capsule-actions">
        <button className="outline" type="button" disabled={busy} onClick={() => setAction(undefined)}>Cancel</button>
        <button className="button danger-button" type="button" disabled={busy} onClick={remove}>{action.label}</button>
      </div>
    </CapsuleDialog>}
  </aside>;
}

function SharingEmailForm({ label, submit, disabled, onCancel, onSubmit }: {
  label: string; submit: string; disabled: boolean; onCancel?: () => void; onSubmit: (email: string) => Promise<void>;
}) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await onSubmit(email.trim()); setEmail(''); }
    catch (err) { setError(sharingErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <form className="sharing-form" onSubmit={send}>
    <label htmlFor={id}>{label}</label>
    <input id={id} name="email" type="email" autoComplete="off" placeholder="friend@example.com" maxLength={254}
      value={email} onChange={event => setEmail(event.target.value)} required disabled={busy || disabled} />
    {error && <p className="error" role="alert">{error}</p>}
    <button className="button" type="submit" disabled={busy || disabled}>{busy ? 'Saving…' : submit}</button>
    {onCancel && <button type="button" className="outline" disabled={busy} onClick={onCancel}>Cancel</button>}
  </form>;
}

'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { formatCapsuleDate } from '@/lib/capsules';
import { lifecycleError, type Progress, type Settings } from '@/lib/lifecycle';
import { CapsuleDialog } from './capsule-dialog';

function ConditionProgress({ node, onApprove }: { node: Progress; onApprove: (id: string) => void }) {
  return <li>
    {node.type === 'GROUP_AND' && <strong>All conditions must pass</strong>}
    {node.type === 'GROUP_OR' && <strong>Any condition can open the capsule</strong>}
    {node.type === 'TIME' && node.unlockAt && <p>Opening time · {formatCapsuleDate(node.unlockAt)} · {node.satisfied ? 'Reached' : 'Waiting'}</p>}
    {node.type === 'DEPENDENCY' && <p>{node.dependencyTitle ?? 'Capsule dependency'} · {node.dependencyStatus === 'UNLOCKED' ? 'Satisfied' : 'Waiting'}</p>}
    {node.type === 'APPROVAL' && <div>
      <p>{node.approvals} of {node.requiredApprovals} approvals</p>
      {node.alreadyApproved && <p>✓ You approved</p>}
      {node.eligible && !node.alreadyApproved && <button className="outline" type="button" onClick={() => onApprove(node.id)}>Approve opening</button>}
    </div>}
    {node.children && <ul>{node.children.map(child => <ConditionProgress key={child.id} node={child} onApprove={onApprove} />)}</ul>}
  </li>;
}

export function SealedStatusPanel({ path, settings, loadError, retry, onApproved }: {
  path: string; settings?: Settings; loadError: unknown; retry: () => void; onApproved: (unlocked: boolean) => void;
}) {
  const { apiFetch } = useAuth();
  const [condition, setCondition] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function approve() {
    if (!condition || busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await apiFetch<{ unlocked: boolean }>(path + '/conditions/' + encodeURIComponent(condition) + '/approvals', { method: 'POST' });
      setCondition(undefined);
      onApproved(result.unlocked);
    } catch (problem) { setError(lifecycleError(problem)); }
    finally { setBusy(false); }
  }

  return <section className="story-canvas sealed-progress">
    <h2>This story is sealed.</h2>
    <p>This capsule is sealed. Its story will be readable once opening conditions are met.</p>
    {!settings && loadError == null && <p role="status">Loading opening progress…</p>}
    {loadError != null && <div><p className="error" role="alert">{lifecycleError(loadError)}</p>
      <button className="outline" type="button" onClick={retry}>Try again</button></div>}
    {settings?.progress && <ul aria-label="Opening progress">
      <ConditionProgress node={settings.progress} onApprove={id => { setCondition(id); setError(''); }} />
    </ul>}
    {settings && !settings.progress && <p>Opening conditions are unavailable.</p>}
    {condition && <CapsuleDialog title="Approve opening?" description="Your approval is permanent and may open this capsule."
      confirmDelete busy={busy} onClose={() => setCondition(undefined)}>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="capsule-actions">
        <button className="outline" type="button" disabled={busy} onClick={() => setCondition(undefined)}>Cancel</button>
        <button className="button" type="button" disabled={busy} onClick={approve}>{busy ? 'Approving…' : 'Confirm approval'}</button>
      </div>
    </CapsuleDialog>}
  </section>;
}

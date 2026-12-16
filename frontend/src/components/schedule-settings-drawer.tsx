'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth-context';
import { lifecycleError, type ConditionType, type DependencyCandidate, type Policy, type Settings } from '@/lib/lifecycle';
import { useCapsuleRequest } from '@/lib/use-capsule-request';

type DateFieldsValue = { date: string; time: string };
type Rule =
  | { type: 'GROUP_AND' | 'GROUP_OR'; children: Rule[] }
  | { type: 'TIME'; when: DateFieldsValue }
  | { type: 'APPROVAL'; threshold: string }
  | { type: 'DEPENDENCY'; capsuleId: string };

const emptyDate = { date: '', time: '' };
const zones = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const labels: Record<ConditionType, string> = {
  TIME: 'Date and time', APPROVAL: 'Group approval', DEPENDENCY: 'Capsule dependency',
  GROUP_AND: 'All must pass (AND)', GROUP_OR: 'Any can open (OR)',
};
const warning = 'I understand an OR condition may open this capsule before the configured date.';

function localFields(value?: string | null) {
  if (!value) return emptyDate;
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return { date: [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-'),
    time: [pad(date.getHours()), pad(date.getMinutes())].join(':') };
}

function dateIso(fields: DateFieldsValue, label: string) {
  const value = new Date(fields.date + 'T' + fields.time);
  if (!Number.isFinite(value.getTime())) throw new Error('Enter a valid ' + label + ' date and time.');
  const roundTrip = localFields(value.toISOString());
  if (roundTrip.date !== fields.date || roundTrip.time !== fields.time)
    throw new Error('Choose an available local ' + label + ' time.');
  if (value.getTime() <= Date.now()) throw new Error('The ' + label + ' time must be in the future.');
  return value.toISOString();
}

function fresh(type: ConditionType): Rule {
  switch (type) {
    case 'TIME': return { type, when: emptyDate };
    case 'APPROVAL': return { type, threshold: '1' };
    case 'DEPENDENCY': return { type, capsuleId: '' };
    default: return { type, children: [fresh('TIME')] };
  }
}

function editRule(node: Policy): Rule {
  switch (node.type) {
    case 'GROUP_AND':
    case 'GROUP_OR': return { type: node.type, children: node.children.map(editRule) };
    case 'TIME': return { type: node.type, when: localFields(node.unlockAt) };
    case 'APPROVAL': return { type: node.type, threshold: String(node.requiredApprovals) };
    case 'DEPENDENCY': return { type: node.type, capsuleId: node.dependencyCapsuleId ?? '' };
  }
}

function serialize(rule: Rule, scheduled: string | null): Policy {
  switch (rule.type) {
    case 'GROUP_AND':
    case 'GROUP_OR': return { type: rule.type, children: rule.children.map(child => serialize(child, scheduled)) };
    case 'TIME': {
      const unlockAt = dateIso(rule.when, 'opening');
      if (scheduled && unlockAt <= scheduled) throw new Error('Opening time must be after the scheduled seal.');
      return { type: rule.type, unlockAt };
    }
    case 'APPROVAL': {
      const requiredApprovals = Number(rule.threshold);
      if (!Number.isInteger(requiredApprovals) || requiredApprovals < 1 || requiredApprovals > 2_147_483_647)
        throw new Error('Enter a valid number of required approvals.');
      return { type: rule.type, requiredApprovals };
    }
    case 'DEPENDENCY':
      if (!rule.capsuleId) throw new Error('Select a discoverable capsule for each dependency.');
      return { type: rule.type, dependencyCapsuleId: rule.capsuleId };
  }
}

function shape(rule: Rule): { time: boolean; bypass: boolean; count: number } {
  if (rule.type === 'GROUP_AND' || rule.type === 'GROUP_OR') {
    const parts = rule.children.map(shape);
    return { time: parts.some(part => part.time), count: 1 + parts.reduce((sum, part) => sum + part.count, 0),
      bypass: rule.type === 'GROUP_AND' ? parts.every(part => part.bypass) : parts.some(part => part.bypass) };
  }
  return { time: rule.type === 'TIME', bypass: rule.type !== 'TIME', count: 1 };
}

function DateFields({ label, value, change }: { label: string; value: DateFieldsValue; change: (next: DateFieldsValue) => void }) {
  return <div className="schedule-date">
    <label>{label} date<input type="date" required value={value.date}
      onChange={event => change({ ...value, date: event.target.value })} /></label>
    <label>{label} time<input type="time" required value={value.time}
      onChange={event => change({ ...value, time: event.target.value })} /></label>
  </div>;
}

function Condition({ value, name, depth, remaining, candidates, change, remove }: {
  value: Rule | null; name: string; depth: number; remaining: number; candidates: DependencyCandidate[];
  change: (next: Rule) => void; remove: () => void;
}) {
  const group = value?.type === 'GROUP_AND' || value?.type === 'GROUP_OR' ? value : null;
  const root = depth === 1;
  return <div className={root ? 'schedule-rule' : 'schedule-rule schedule-nested'}>
    <label>{name}
      <select value={value?.type ?? ''} onChange={event => {
        const type = event.target.value as ConditionType | '';
        if (!type) { remove(); return; }
        if (type === 'GROUP_AND' || type === 'GROUP_OR') {
          change({ type, children: group?.children ?? [value ?? fresh('TIME')] });
        } else change(fresh(type));
      }}>
        {root && <option value="">Not configured</option>}
        {Object.entries(labels).filter(([type]) => !type.startsWith('GROUP') || (depth < 5 && (remaining > 0 || group)))
          .map(([type, label]) => <option key={type} value={type}>{label}</option>)}
      </select>
    </label>
    {value?.type === 'TIME' && <DateFields label="Open" value={value.when} change={when => change({ ...value, when })} />}
    {value?.type === 'APPROVAL' && <label>Required approvals
      <input type="number" min="1" max="2147483647" step="1" required value={value.threshold}
        onChange={event => change({ ...value, threshold: event.target.value })} /></label>}
    {value?.type === 'DEPENDENCY' && <label>Capsule dependency
      <select required value={value.capsuleId} onChange={event => change({ ...value, capsuleId: event.target.value })}>
        <option value="">Select a capsule</option>
        {candidates.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}
      </select></label>}
    {group?.children.map((child, index) => <Condition key={index}
      value={child} depth={depth + 1} name={'Condition ' + (index + 1) + ' type'} remaining={remaining} candidates={candidates}
      change={next => change({ ...group, children: group.children.map((part, position) => position === index ? next : part) })}
      remove={() => {
        const children = group.children.filter((_, position) => position !== index);
        if (children.length) change({ ...group, children });
        else remove();
      }} />)}
    {group && remaining > 0 && <button className="outline" type="button"
      onClick={() => change({ ...group, children: [...group.children, fresh('APPROVAL')] })}>+ Add condition</button>}
    {root && value && !group && remaining >= 2 && <button className="outline" type="button"
      onClick={() => change({ type: 'GROUP_AND', children: [value, fresh('APPROVAL')] })}>+ Add condition</button>}
    {!root && <button className="text-action" type="button" onClick={remove}>Remove condition</button>}
  </div>;
}

function ScheduleForm({ settings, candidates, path, onSaved }: {
  settings: Settings; candidates: DependencyCandidate[]; path: string; onSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const [seal, setSeal] = useState(localFields(settings.scheduledSealAt));
  const [automatic, setAutomatic] = useState(!!settings.scheduledSealAt);
  const [rule, setRule] = useState<Rule | null>(() => settings.policy ? editRule(settings.policy) : null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const signature = JSON.stringify({ automatic, seal, rule });
  const [saved, setSaved] = useState(signature);
  const dirty = signature !== saved;
  const facts = rule ? shape(rule) : { time: false, bypass: false, count: 0 };
  const risk = facts.time && facts.bypass;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (risk && !confirmed)) return;
    setBusy(true);
    setError('');
    try {
      const scheduledSealAt = automatic ? dateIso(seal, 'sealing') : null;
      const policy = rule ? serialize(rule, scheduledSealAt) : null;
      await apiFetch<Settings>(path + '/settings', { method: 'PATCH',
        body: JSON.stringify({ scheduledSealAt, policy, confirmEarlyOpening: confirmed }) });
      setSaved(signature);
      onSaved();
    } catch (problem) { setError(lifecycleError(problem)); }
    finally { setBusy(false); }
  }

  return <form className="schedule-form" onSubmit={save}>
    <section>
      <h3 className="eyebrow">Sealing</h3>
      <div className="schedule-toggle"><span>Automatic sealing</span>
        <button type="button" role="switch" aria-label="Automatic sealing" aria-checked={automatic}
          className="capsule-badge schedule-switch" data-status={automatic ? 'UNLOCKED' : 'DRAFT'}
          onClick={() => setAutomatic(value => !value)}>{automatic ? 'On' : 'Off'}</button>
      </div>
      {automatic && <DateFields label="Seal" value={seal} change={setSeal} />}
      <p>Editing stops at the scheduled time. You may seal earlier manually.</p>
    </section>
    <section>
      <h3 className="eyebrow">Opening</h3>
      <Condition value={rule} name="Condition type" depth={1} remaining={25 - facts.count} candidates={candidates}
        change={next => { setRule(next); setConfirmed(false); }} remove={() => { setRule(null); setConfirmed(false); }} />
      <p>Add time, voting, or dependency conditions. Times use {zones()}.</p>
      {risk && <div className="schedule-warning">
        <p>An OR branch can open this capsule before the configured date.</p>
        <label><input type="checkbox" checked={confirmed} required={dirty} onChange={event => setConfirmed(event.target.checked)} />{warning}</label>
      </div>}
    </section>
    <footer>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button" type="submit" disabled={!dirty || busy || (risk && !confirmed)}>
        {busy ? 'Saving…' : 'Save settings'}
      </button>
      <p role="status">{dirty ? 'Unsaved changes' : 'Settings saved'}</p>
    </footer>
  </form>;
}

export function ScheduleSettingsDrawer({ path, onClose, onSaved }: { path: string; onClose: () => void; onSaved: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const settings = useCapsuleRequest<Settings>(path + '/settings');
  const candidates = useCapsuleRequest<{ candidates: DependencyCandidate[] }>(path + '/dependency-candidates');
  const error = settings.result?.error ?? candidates.result?.error;
  useEffect(() => { heading.current?.focus(); }, []);

  return <aside id="schedule-settings" className="editor-details schedule-drawer" aria-labelledby="schedule-heading"
    onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <div className="sharing-header">
      <h2 id="schedule-heading" ref={heading} tabIndex={-1}>Schedule settings</h2>
      <button className="text-action" type="button" aria-label="Close schedule settings" onClick={onClose}>×</button>
    </div>
    <p>Choose when to seal and when the story may be opened.</p>
    {error ? <div><p role="alert" className="error">{lifecycleError(error)}</p>
      <button type="button" className="outline" onClick={() => { settings.retry(); candidates.retry(); }}>Try again</button></div>
      : settings.result?.data && candidates.result?.data
        ? <ScheduleForm settings={settings.result.data} candidates={candidates.result.data.candidates} path={path} onSaved={onSaved} />
        : <p role="status">Loading settings…</p>}
  </aside>;
}

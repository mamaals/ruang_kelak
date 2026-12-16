'use client';

import { useId, useState, type FormEvent } from 'react';
import { capsuleErrorMessage } from '@/lib/capsules';

const validTitleCharacters = /^(?:[^\0\p{Cf}]|[\u200c\u200d])*$/u;
const hasVisibleCharacter = /[^\s\p{Cf}]/u;

export function CapsuleNameForm({ initialTitle = '', submitLabel, busy, onCancel, onSave }: {
  initialTitle?: string;
  submitLabel: string;
  busy: boolean;
  onCancel: () => void;
  onSave: (title: string) => Promise<void>;
}) {
  const errorId = useId();
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = String(new FormData(event.currentTarget).get('title') ?? '');
    const title = input.trim();
    if ([...title].length > 120 || !validTitleCharacters.test(input) || !hasVisibleCharacter.test(title)) {
      setError('Enter a capsule name of 1–120 valid characters.');
      return;
    }
    setError('');
    try { await onSave(title); }
    catch (err) { setError(capsuleErrorMessage(err)); }
  }

  return (
    <form className="capsule-name-form" onSubmit={submit} noValidate>
      <label>Capsule name
        <input name="title" defaultValue={initialTitle} placeholder="e.g. Our university days" required disabled={busy}
          aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} />
      </label>
      {error && <p id={errorId} role="alert" className="error">{error}</p>}
      <div className="capsule-actions">
        <button className="outline" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="button" type="submit" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  );
}

'use client';

import { useId, useState, type FormEvent } from 'react';
import { capsuleErrorMessage } from '@/lib/capsules';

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
    if (!title || [...title].length > 120 || /[\0\p{Cf}]/u.test(input)) {
      setError('Isi nama kapsul dengan 1–120 karakter yang valid.');
      return;
    }
    setError('');
    try { await onSave(title); }
    catch (err) { setError(capsuleErrorMessage(err)); }
  }

  return (
    <form className="capsule-name-form" onSubmit={submit} noValidate>
      <label>
        Nama kapsul
        <input name="title" defaultValue={initialTitle} required disabled={busy}
          aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} />
      </label>
      {error && <p id={errorId} role="alert" className="error">{error}</p>}
      <div className="capsule-actions">
        <button className="outline" type="button" onClick={onCancel} disabled={busy}>Batal</button>
        <button className="button" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : submitLabel}</button>
      </div>
    </form>
  );
}

'use client';

import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  mediaLabels, mediaRules, storyErrorMessage, validateMediaFile, validateStoryText, type MediaType, type StoryMedia,
} from '@/lib/blocks';
import { CapsuleDialog } from './capsule-dialog';

export function MediaBlockModal({ capsulePath, type, initialCaption, replacing, onClose, onAttach }: {
  capsulePath: string;
  type: MediaType;
  initialCaption: string;
  replacing: boolean;
  onClose: () => void;
  onAttach: (assetId: string, caption: string) => Promise<void>;
}) {
  const { apiFetch } = useAuth();
  const uploaded = useRef<{ file: File; id: string } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = mediaLabels[type].toLowerCase();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const file = event.currentTarget.querySelector<HTMLInputElement>('input[name=file]')?.files?.[0];
    const caption = String(form.get('caption') ?? '');
    if (!(file instanceof File) || !file.name) { setError('Choose a file to upload.'); return; }
    const invalid = validateMediaFile(file, type);
    if (invalid) { setError(invalid); return; }
    if (!validateStoryText(caption, 500)) { setError('Enter a caption of at most 500 valid characters.'); return; }

    setError('');
    setBusy(true);
    try {
      if (uploaded.current?.file !== file) {
        const data = new FormData();
        data.append('mediaType', type);
        data.append('file', file);
        const result = await apiFetch<{ asset: StoryMedia }>(capsulePath + '/media', { method: 'POST', body: data });
        uploaded.current = { file, id: result.asset.id };
      }
      await onAttach(uploaded.current.id, caption.trim());
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.code === 'MEDIA_NOT_AVAILABLE')) uploaded.current = undefined;
      setError(storyErrorMessage(err));
    } finally { setBusy(false); }
  }

  return (
    <CapsuleDialog title={(replacing ? 'Replace ' : 'Add ') + label} showClose busy={busy} onClose={onClose}>
      <form className="story-form" onSubmit={submit} noValidate>
        <label>{mediaLabels[type]} file
          <input name="file" type="file" accept={mediaRules[type].accept} disabled={busy}
            onChange={() => { uploaded.current = undefined; setError(''); }} required />
        </label>
        <p className="story-input-note">Up to {mediaRules[type].limitMiB} MiB.</p>
        <label>Caption <textarea name="caption" rows={2} defaultValue={initialCaption} disabled={busy} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="capsule-actions">
          <button type="button" className="outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="button" disabled={busy}>{busy ? 'Uploading…' : replacing ? 'Replace media' : 'Add block'}</button>
        </div>
      </form>
    </CapsuleDialog>
  );
}

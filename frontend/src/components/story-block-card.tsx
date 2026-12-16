'use client';

import { useId, useState, type DragEvent, type FormEvent } from 'react';
import {
  blockLabels, blockNumber, mediaLabels, mediaSize, storyErrorMessage, validateStoryText, type StoryBlock,
} from '@/lib/blocks';
import type { CapsuleRealtime } from '@/lib/use-capsule-realtime';
import { CollaborativeTextEditor } from './collaborative-text-editor';
import { StoryAudio, StoryImage, StoryVideo } from './story-media';

export type BlockField = 'textContent' | 'caption';

export function StoryBlockCard({ block, total, editable, busy, menuOpen, field, onMenu, onMove, onEdit, onSave, onCancel,
  onReplace, onDelete, onDragStart, onDragEnd, onDragOver, onDrop, realtime, onTextSaving }: {
  block: StoryBlock;
  realtime: CapsuleRealtime;
  onTextSaving: (saving: boolean) => void;
  total: number;
  editable: boolean;
  busy: boolean;
  menuOpen: boolean;
  field?: BlockField;
  onMenu: (open: boolean) => void;
  onMove: (position: number) => void;
  onEdit: (field: BlockField) => void;
  onSave: (value: string) => Promise<void>;
  onCancel: () => void;
  onReplace: () => void;
  onDelete: () => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
}) {
  const menuId = useId();
  const number = blockNumber(block.position);
  const label = blockLabels[block.type];
  const text = block.type === 'TEXT';
  const media = block.media;
  const choose = (action: () => void) => { onMenu(false); action(); };

  const audio = media?.mediaType === 'AUDIO';
  const mediaInfo = media && <div className="story-media-info">
    {!audio && block.caption && <p className="story-caption">{block.caption}</p>}
    <p className="story-filename">{audio && block.caption ? block.caption + ' · ' : ''}
      {media.originalFilename} · {mediaSize(media.sizeBytes)}</p>
    {editable && <div className="story-media-actions">
      <button type="button" className="text-action" disabled={busy} onClick={() => onEdit('caption')}>Edit caption</button>
      <button type="button" className="text-action" disabled={busy} onClick={onReplace}>
        Replace {mediaLabels[media.mediaType].toLowerCase()}
      </button>
    </div>}
  </div>;

  return (
    <article className="story-block" id={'block-' + block.id} aria-label={number + ' ' + label}
      onDragOver={onDragOver} onDrop={onDrop}>
      <header className="story-block-heading">
        {editable && <button type="button" className="story-drag" draggable={!busy}
          title="Drag to reorder, or use the up and down arrow keys" disabled={busy}
          aria-label={'Reorder block ' + number} onDragStart={onDragStart} onDragEnd={onDragEnd}
          onKeyDown={event => {
            const target = event.key === 'ArrowUp' ? block.position - 1
              : event.key === 'ArrowDown' ? block.position + 1 : undefined;
            if (target === undefined) return;
            event.preventDefault();
            if (target >= 0 && target < total) onMove(target);
          }}>⋮⋮</button>}
        <h2><span>{number}</span> {label}</h2>
        <p>Added by {block.creator.name}</p>
        {editable && <div className="story-menu-wrap" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) onMenu(false);
        }} onKeyDown={event => {
          if (event.key !== 'Escape' || !menuOpen) return;
          event.preventDefault();
          event.currentTarget.querySelector('button')?.focus();
          onMenu(false);
        }}>
          <button className="story-more" type="button" aria-label={'Actions for block ' + number}
            aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined} disabled={busy}
            onClick={() => onMenu(!menuOpen)}>…</button>
          {menuOpen && <div className="row-menu" id={menuId}>
            <button type="button" disabled={block.position === 0} onClick={() => choose(() => onMove(block.position - 1))}>Move up</button>
            <button type="button" disabled={block.position === total - 1} onClick={() => choose(() => onMove(block.position + 1))}>Move down</button>
            <button type="button" onClick={() => choose(() => onEdit(text ? 'textContent' : 'caption'))}>{text ? 'Edit' : 'Edit caption'}</button>
            {media && <button type="button" onClick={() => choose(onReplace)}>Replace {mediaLabels[media.mediaType].toLowerCase()}</button>}
            <button type="button" onClick={() => choose(onDelete)}>Delete block</button>
          </div>}
        </div>}
      </header>
      {text && field !== 'textContent' && <p className="story-text">{block.textContent || 'No text yet.'}</p>}
      {media?.mediaType === 'IMAGE' && <div className="story-media-row">
        <StoryImage key={media.id} asset={media} caption={block.caption} />{mediaInfo}
      </div>}
      {media?.mediaType === 'AUDIO' && <StoryAudio key={media.id} asset={media} readOnly={!editable}>{mediaInfo}</StoryAudio>}
      {media?.mediaType === 'VIDEO' && <StoryVideo key={media.id} asset={media}>{mediaInfo}</StoryVideo>}
      {field === 'textContent' && <CollaborativeTextEditor blockId={block.id} initial={block.textContent ?? ''}
        realtime={realtime} onSaving={onTextSaving} onDone={onCancel} />}
      {field === 'caption' && <BlockEditor initial={block.caption ?? ''} busy={busy} onSave={onSave} onCancel={onCancel} />}
    </article>
  );
}

function BlockEditor({ initial, busy, onSave, onCancel }: {
  initial: string;
  busy: boolean;
  onSave: (value: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('value') ?? '');
    if (!validateStoryText(value, 500)) {
      setError('Enter at most 500 valid characters.');
      return;
    }
    setError('');
    try { await onSave(value); }
    catch (err) { setError(storyErrorMessage(err)); }
  }

  return (
    <form className="story-form story-inline-form" onSubmit={submit}>
      <label>Caption<textarea autoFocus name="value" defaultValue={initial} rows={2} disabled={busy} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="capsule-actions">
        <button type="button" className="outline" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="button" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}

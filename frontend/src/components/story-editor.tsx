'use client';

import { useRef, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { storyErrorMessage, type MediaType, type StoryBlock, type StoryResponse } from '@/lib/blocks';
import { AddBlockBar } from './add-block-bar';
import { upsertStoryBlock, type CapsuleRealtime } from '@/lib/use-capsule-realtime';
import { DeleteBlockDialog } from './delete-block-dialog';
import { MediaBlockModal } from './media-block-modal';
import { StoryBlockCard, type BlockField } from './story-block-card';

type BlockResponse = { block: StoryBlock };
type MediaEdit = { type: MediaType; block?: StoryBlock };

export function StoryEditor({ capsulePath, editable, blocks, onBlocks, realtime, textSaving, onTextSaving }: {
  capsulePath: string;
  editable: boolean;
  blocks: StoryBlock[];
  onBlocks: (change: (blocks: StoryBlock[]) => StoryBlock[]) => void;
  realtime: CapsuleRealtime;
  textSaving: boolean;
  onTextSaving: (saving: boolean) => void;
}) {
  const { apiFetch } = useAuth();
  const path = capsulePath + '/blocks';
  const dragging = useRef<string | null>(null);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<string>();
  const [edit, setEdit] = useState<{ id: string; field: BlockField }>();
  const [media, setMedia] = useState<MediaEdit>();
  const [deleting, setDeleting] = useState<StoryBlock>();
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const blockPath = (id: string) => path + '/' + encodeURIComponent(id);

  async function mutate<T>(work: () => Promise<T>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try { return await work(); }
    finally { running.current = false; setBusy(false); }
  }

  async function addText() {
    try {
      await mutate(async () => {
        const { block } = await apiFetch<BlockResponse>(path, { method: 'POST', body: JSON.stringify({ type: 'TEXT' }) });
        if (realtime.shouldApplyLocal()) onBlocks(current => upsertStoryBlock(current, block));
        setEdit({ id: block.id, field: 'textContent' });
      });
    } catch (err) { setError(storyErrorMessage(err)); }
  }

  async function move(id: string, targetPosition: number) {
    if (targetPosition < 0 || targetPosition >= blocks.length || blocks[targetPosition].id === id) return;
    try {
      await mutate(async () => {
        const result = await apiFetch<StoryResponse>(path + '/reorder', {
          method: 'POST', body: JSON.stringify({ blockId: id, targetPosition }),
        });
        if (realtime.shouldApplyLocal()) onBlocks(() => result.blocks);
      });
    } catch (err) { setError(storyErrorMessage(err)); }
  }

  async function saveCaption(id: string, caption: string) {
    await mutate(async () => {
      const { block } = await apiFetch<BlockResponse>(blockPath(id), {
        method: 'PATCH', body: JSON.stringify({ caption }),
      });
      if (realtime.shouldApplyLocal()) onBlocks(current => upsertStoryBlock(current, block));
      setEdit(undefined);
    });
  }

  async function attach(assetId: string, caption: string) {
    if (!media) return;
    const body = { mediaAssetId: assetId, caption };
    const replacing = media.block;
    const { block } = replacing
      ? await apiFetch<BlockResponse>(blockPath(replacing.id), { method: 'PATCH', body: JSON.stringify(body) })
      : await apiFetch<BlockResponse>(path, { method: 'POST', body: JSON.stringify({ ...body, type: media.type }) });
    if (realtime.shouldApplyLocal()) onBlocks(current => upsertStoryBlock(current, block));
    setMedia(undefined);
  }

  async function remove() {
    if (!deleting) return;
    setDeleteError('');
    try {
      await mutate(async () => {
        const result = await apiFetch<StoryResponse>(blockPath(deleting.id), { method: 'DELETE' });
        if (realtime.shouldApplyLocal()) onBlocks(() => result.blocks);
        if (edit?.id === deleting.id) setEdit(undefined);
        setDeleting(undefined);
      });
    } catch (err) { setDeleteError(storyErrorMessage(err)); }
  }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {blocks.length > 0 ? <div className="story-block-list" aria-label="Memory blocks">
        {blocks.map(block => <StoryBlockCard key={block.id} block={block} total={blocks.length} editable={editable}
          realtime={realtime} onTextSaving={onTextSaving}
          busy={busy || textSaving} menuOpen={menu === block.id} field={editable && edit?.id === block.id ? edit.field : undefined}
          onMenu={open => setMenu(open ? block.id : undefined)} onMove={position => { void move(block.id, position); }}
          onEdit={field => setEdit({ id: block.id, field })} onCancel={() => setEdit(undefined)}
          onSave={value => saveCaption(block.id, value)}
          onReplace={() => { if (block.media) setMedia({ type: block.media.mediaType, block }); }}
          onDelete={() => { setDeleteError(''); setDeleting(block); }}
          onDragStart={event => {
            dragging.current = block.id;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', block.id);
          }}
          onDragEnd={() => { dragging.current = null; }}
          onDragOver={event => {
            if (!editable || textSaving || !dragging.current || dragging.current === block.id) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
          }}
          onDrop={event => {
            const id = dragging.current;
            if (!editable || textSaving || !id) return;
            event.preventDefault();
            dragging.current = null;
            void move(id, block.position);
          }} />)}
      </div> : <section className="story-canvas">
        <h2>{editable ? 'Every story starts somewhere.' : 'No story blocks yet.'}</h2>
        {editable && <>
          <p>Write a letter, add a photograph, or save a voice or video.</p>
          <small>Choose a memory block below to begin.</small>
        </>}
      </section>}
      {editable && <AddBlockBar busy={busy || textSaving} onText={addText} onMedia={type => setMedia({ type })} />}
      {editable && media && <MediaBlockModal capsulePath={capsulePath} type={media.type} replacing={Boolean(media.block)}
        initialCaption={media.block?.caption ?? ''} onClose={() => setMedia(undefined)} onAttach={attach} />}
      {editable && deleting && <DeleteBlockDialog block={deleting} busy={busy} error={deleteError}
        onClose={() => setDeleting(undefined)} onDelete={remove} />}
    </>
  );
}

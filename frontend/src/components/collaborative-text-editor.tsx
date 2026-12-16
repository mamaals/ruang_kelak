'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { validateStoryText } from '@/lib/blocks';
import type { CapsuleRealtime } from '@/lib/use-capsule-realtime';

function replaceText(text: Y.Text, value: string) {
  const before = [...text.toString()];
  const after = [...value];
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > prefix && endAfter > prefix && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  const index = before.slice(0, prefix).join('').length;
  const remove = before.slice(prefix, endBefore).join('').length;
  if (remove) text.delete(index, remove);
  if (prefix < endAfter) text.insert(index, after.slice(prefix, endAfter).join(''));
}

export function CollaborativeTextEditor({ blockId, initial, realtime, onSaving, onDone }: {
  blockId: string;
  initial: string;
  realtime: CapsuleRealtime;
  onSaving: (saving: boolean) => void;
  onDone: () => void;
}) {
  const { connected, push, reconnect, subscribe, sync } = realtime;
  const input = useRef<HTMLTextAreaElement>(null);
  const change = useRef<(value: string) => void>(() => {});
  const endComposition = useRef<(value: string) => void>(() => {});
  const composing = useRef(false);
  const selection = useRef<{ start: number; end: number; direction: HTMLTextAreaElement['selectionDirection'] } | undefined>(undefined);
  const needsRestore = useRef(false);
  const [value, setValue] = useState(initial);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState('');
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    const range = selection.current;
    const element = input.current;
    if (range && element && element === document.activeElement)
      element.setSelectionRange(range.start, range.end, range.direction);
    selection.current = undefined;
  }, [value]);

  useEffect(() => {
    if (!connected) { setReady(false); return; }
    let active = true;
    let loading = true;
    let sending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: Uint8Array[] = [];
    let deferred: Uint8Array[] = [];
    let doc = new Y.Doc();
    const hadPending = needsRestore.current;

    function saveStatus(next: boolean) {
      setSaving(next);
      onSaving(next);
    }

    function applyRemote(bytes: Uint8Array) {
      const text = doc.getText('content');
      const previous = text.toString();
      const element = input.current;
      const focused = element && element === document.activeElement;
      const start = focused ? Y.createRelativePositionFromTypeIndex(text, Math.min(element.selectionStart, text.length)) : null;
      const end = focused ? Y.createRelativePositionFromTypeIndex(text, Math.min(element.selectionEnd, text.length)) : null;
      Y.applyUpdate(doc, bytes);
      const next = text.toString();
      if (next === previous) return;
      if (start && end && element) selection.current = {
        start: Y.createAbsolutePositionFromRelativePosition(start, doc)?.index ?? Math.min(element.selectionStart, text.length),
        end: Y.createAbsolutePositionFromRelativePosition(end, doc)?.index ?? Math.min(element.selectionEnd, text.length),
        direction: element.selectionDirection,
      };
      setValue(next);
    }

    const unsubscribe = subscribe(blockId, bytes => {
      if (loading || composing.current) deferred.push(bytes);
      else applyRemote(bytes);
    });

    async function hydrate(fresh: boolean, recovering: boolean) {
      loading = true;
      composing.current = false;
      setReady(false);
      try {
        const state = await sync(blockId, fresh);
        if (!active) return;
        doc.destroy();
        doc = new Y.Doc();
        const text = doc.getText('content');
        Y.applyUpdate(doc, state);
        for (const bytes of deferred) Y.applyUpdate(doc, bytes);
        deferred = [];
        setValue(text.toString());
        loading = false;
        setReady(true);
        if (recovering) {
          setAlert('Changes could not be confirmed. Restored the latest story state.');
          needsRestore.current = false;
        }
      } catch {
        if (active) setAlert('Could not load live text. Try again.');
      }
    }

    async function flush() {
      if (sending || !pending.length || !active) return;
      sending = true;
      const update = Y.mergeUpdates(pending);
      pending = [];
      try {
        await push(blockId, update);
      } catch {
        if (!active) return;
        pending = [];
        saveStatus(false);
        needsRestore.current = true;
        setAlert('Changes could not be saved. Restoring the latest story state…');
        setReady(false);
        reconnect();
      } finally {
        sending = false;
        if (active && !pending.length) saveStatus(false);
        if (active && pending.length) void flush();
      }
    }

    change.current = next => {
      if (loading) return;
      const text = doc.getText('content');
      if (!validateStoryText(next, 50_000)) {
        setAlert('Enter at most 50,000 valid characters.');
        setValue(text.toString());
        return;
      }
      setAlert('');
      if (text.toString() === next) return;
      doc.once('update', (update: Uint8Array) => pending.push(update));
      doc.transact(() => replaceText(text, next));
      setValue(text.toString());
      saveStatus(true);
      clearTimeout(timer);
      timer = setTimeout(() => { void flush(); }, 120);
    };
    endComposition.current = next => {
      composing.current = false;
      change.current(next);
      for (const bytes of deferred) applyRemote(bytes);
      deferred = [];
    };

    void hydrate(hadPending, hadPending);
    return () => {
      active = false;
      if (pending.length || sending) needsRestore.current = true;
      composing.current = false;
      clearTimeout(timer);
      unsubscribe();
      doc.destroy();
      change.current = () => {};
      endComposition.current = () => {};
      saveStatus(false);
    };
  }, [blockId, connected, onSaving, push, reconnect, subscribe, sync, attempt]);

  return <div className="story-form story-inline-form">
    <label>Story text<textarea ref={input} autoFocus rows={4} value={value} readOnly={!ready || !connected}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={event => endComposition.current(event.currentTarget.value)}
      onChange={event => {
        if (composing.current) setValue(event.target.value);
        else change.current(event.target.value);
      }} /></label>
    {alert && <p className="error" role="alert">{alert}</p>}
    {!ready && <p role="status">{connected ? 'Synchronizing story text…' : 'Connecting to live editing…'}</p>}
    <div className="capsule-actions">
      {connected && !ready && alert && <button type="button" className="outline" onClick={() => setAttempt(n => n + 1)}>Retry</button>}
      <button type="button" className="button" onClick={onDone} disabled={saving}>Done</button>
    </div>
  </div>;
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { ApiError } from './api-client';
import { useAuth } from './auth-context';
import type { StoryBlock } from './blocks';

export type OnlineUser = { userId: string; name: string };
type DocumentState = { blockId: string; state: Uint8Array | ArrayBuffer; revision: number };
type TextVersion = { blockId: string; textContent: string; revision: number; updatedAt: string };
type TextEvent = TextVersion & { capsuleId: string; update: Uint8Array | ArrayBuffer };
type Scoped = { capsuleId: string };
type Ack<T> = ({ ok: true } & T) | { ok: false; error: { code: string; statusCode: number } };
type BlockChange = (blocks: StoryBlock[]) => StoryBlock[];

type Handlers = {
  onBlocks: (change: BlockChange) => void;
  onActivity: () => void;
  onLifecycle: (status?: 'SEALED' | 'UNLOCKED') => void;
  onRename: (title: string, updatedAt: string) => void;
  onAccessLost: (message: string) => void;
  onPresenceChange: () => void;
  reconcile: (signal: AbortSignal) => Promise<void>;
};

const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1').origin;

export function upsertStoryBlock(blocks: StoryBlock[], block: StoryBlock) {
  return [...blocks.filter(item => item.id !== block.id), block].sort((a, b) => a.position - b.position);
}

async function requestAck<T>(socket: Socket, event: string, body: object) {
  const response: Ack<T> = await socket.timeout(8000).emitWithAck(event, body);
  if (!response.ok) throw new ApiError(response.error.statusCode, response.error.code);
  return response;
}

export function useCapsuleRealtime(capsuleId: string | null, handlers: Handlers) {
  const { session, refreshSession } = useAuth();
  const accessToken = session?.accessToken;
  const callbacks = useRef(handlers);
  const token = useRef(accessToken);
  const socket = useRef<Socket | null>(null);
  const joined = useRef(false);
  const documents = useRef(new Map<string, DocumentState>());
  const revisions = useRef(new Map<string, number>());
  const listeners = useRef(new Map<string, (update: Uint8Array) => void>());
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);

  useEffect(() => { callbacks.current = handlers; }, [handlers]);
  useEffect(() => {
    token.current = accessToken;
    const client = socket.current;
    if (!accessToken || !client?.connected) return;
    void requestAck(client, 'auth:refresh', { token: accessToken }).catch(error => {
      if (error instanceof ApiError && error.status === 401 && client === socket.current) client.disconnect().connect();
    });
  }, [accessToken]);

  const applyText = useCallback((event: TextVersion) => {
    if (event.revision <= (revisions.current.get(event.blockId) ?? -1)) return;
    revisions.current.set(event.blockId, event.revision);
    documents.current.delete(event.blockId);
    callbacks.current.onBlocks(blocks => blocks.map(block => block.id === event.blockId
      ? { ...block, textContent: event.textContent, updatedAt: event.updatedAt } : block));
  }, []);

  useEffect(() => {
    if (!capsuleId) return;
    const id = capsuleId.toLowerCase();
    let active = true;
    let load: AbortController | undefined;
    let queued: (() => void)[] | undefined;
    let refreshAttemptedFor: string | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const client = io(apiOrigin + '/realtime', {
      autoConnect: false,
      auth: done => done({ token: token.current }),
    });
    socket.current = client;

    function clearRoom() {
      joined.current = false;
      load?.abort();
      queued = undefined;
      documents.current.clear();
      revisions.current.clear();
      setConnected(false);
      setOnlineUsers([]);
    }

    function loseAccess(message: string) {
      if (!active) return;
      client.disconnect();
      clearRoom();
      callbacks.current.onAccessLost(message);
    }

    function receive(event: Scoped, action: () => void) {
      if (!active || event.capsuleId !== id) return;
      if (queued) queued.push(action);
      else if (joined.current) action();
    }

    async function recoverToken() {
      const previous = token.current;
      if (!active || !previous || previous === refreshAttemptedFor) return;
      refreshAttemptedFor = previous;
      try {
        const next = await refreshSession();
        if (active) {
          token.current = next.accessToken;
          client.connect();
        }
      } catch { /* AuthProvider handles an expired session. */ }
    }

    client.on('connect', () => {
      const controller = new AbortController();
      load = controller;
      queued = [];
      void (async () => {
        try {
          const data = await requestAck<{ documents: DocumentState[]; onlineUsers: OnlineUser[] }>(
            client, 'capsule:join', { capsuleId: id });
          await callbacks.current.reconcile(controller.signal);
          if (controller.signal.aborted || !active) return;
          for (const doc of data.documents) {
            documents.current.set(doc.blockId, doc);
            revisions.current.set(doc.blockId, doc.revision);
          }
          setOnlineUsers(data.onlineUsers);
          joined.current = true;
          for (const action of queued ?? []) action();
          queued = undefined;
          setConnected(true);
        } catch (error) {
          if (controller.signal.aborted || !active) return;
          if (error instanceof ApiError && error.status === 404) {
            loseAccess('Your access to this capsule was removed.');
          } else {
            client.disconnect();
            retry = setTimeout(() => { if (active) client.connect(); }, 1500);
          }
        }
      })();
    });
    client.on('disconnect', reason => {
      clearRoom();
      if (reason === 'io server disconnect') void recoverToken();
    });
    client.on('connect_error', error => {
      if (error.data?.code === 'UNAUTHORIZED') void recoverToken();
    });
    client.on('presence:updated', (event: Scoped & { onlineUsers: OnlineUser[] }) =>
      receive(event, () => {
        setOnlineUsers(event.onlineUsers);
        callbacks.current.onPresenceChange();
      }));
    client.on('block:created', (event: Scoped & { block: StoryBlock }) =>
      receive(event, () => callbacks.current.onBlocks(blocks => upsertStoryBlock(blocks, event.block))));
    client.on('block:updated', (event: Scoped & { block: StoryBlock }) =>
      receive(event, () => callbacks.current.onBlocks(blocks => upsertStoryBlock(blocks, event.block))));
    client.on('blocks:reordered', (event: Scoped & { blocks: StoryBlock[] }) =>
      receive(event, () => callbacks.current.onBlocks(() => event.blocks)));
    client.on('block:deleted', (event: Scoped & { deletedBlockId: string; blocks: StoryBlock[] }) =>
      receive(event, () => {
        revisions.current.delete(event.deletedBlockId);
        documents.current.delete(event.deletedBlockId);
        callbacks.current.onBlocks(() => event.blocks);
      }));
    client.on('yjs:update', (event: TextEvent) => receive(event, () => {
      listeners.current.get(event.blockId)?.(new Uint8Array(event.update));
      applyText(event);
    }));
    client.on('capsule:sealed', (event: Scoped) => receive(event, () => {
      documents.current.clear();
      revisions.current.clear();
      callbacks.current.onLifecycle('SEALED');
    }));
    client.on('capsule:unlocked', (event: Scoped) =>
      receive(event, () => callbacks.current.onLifecycle('UNLOCKED')));
    for (const name of ['capsule:settingsUpdated', 'approval:recorded']) {
      client.on(name, (event: Scoped) => receive(event, () => callbacks.current.onLifecycle()));
    }
    client.on('capsule:renamed', (event: Scoped & { title: string; updatedAt: string }) =>
      receive(event, () => callbacks.current.onRename(event.title, event.updatedAt)));
    for (const name of ['activity:recorded', 'block:created', 'block:updated', 'blocks:reordered', 'block:deleted',
      'capsule:renamed', 'capsule:settingsUpdated', 'capsule:sealed', 'approval:recorded', 'capsule:unlocked']) {
      client.on(name, (event: Scoped) => receive(event, () => callbacks.current.onActivity()));
    }
    client.on('membership:revoked', (event: Scoped) => {
      if (event.capsuleId === id) loseAccess('Your access to this capsule was removed.');
    });
    client.on('capsule:deleted', (event: Scoped) => {
      if (event.capsuleId === id) loseAccess('This capsule was deleted.');
    });
    client.connect();
    return () => {
      active = false;
      clearTimeout(retry);
      client.removeAllListeners();
      client.disconnect();
      clearRoom();
      socket.current = null;
    };
  }, [capsuleId, refreshSession, applyText]);

  const sync = useCallback(async (blockId: string, fresh = false) => {
    const client = socket.current;
    if (!joined.current || !client || !capsuleId) throw new Error('Disconnected');
    const doc = !fresh ? documents.current.get(blockId) : undefined;
    const result = doc ?? await requestAck<DocumentState>(client, 'yjs:sync', { blockId, capsuleId });
    return new Uint8Array(result.state);
  }, [capsuleId]);

  const push = useCallback(async (blockId: string, update: Uint8Array) => {
    const client = socket.current;
    if (!joined.current || !client || !capsuleId) throw new Error('Disconnected');
    const data = await requestAck<TextVersion>(client, 'yjs:update', { blockId, capsuleId, update });
    if (joined.current && socket.current === client) applyText(data);
  }, [capsuleId, applyText]);

  const subscribe = useCallback((blockId: string, listener: (update: Uint8Array) => void) => {
    listeners.current.set(blockId, listener);
    return () => { if (listeners.current.get(blockId) === listener) listeners.current.delete(blockId); };
  }, []);

  const reconnect = useCallback(() => socket.current?.disconnect().connect(), []);
  const shouldApplyLocal = useCallback(() => !joined.current, []);
  return { connected, onlineUsers, sync, push, subscribe, reconnect, shouldApplyLocal };
}

export type CapsuleRealtime = ReturnType<typeof useCapsuleRealtime>;

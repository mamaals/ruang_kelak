'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { clearOpeningRituals } from './opening-ritual';
import { ApiError, request, requestBlob, type Session } from './api-client';

type Auth = {
  status: 'loading' | 'authenticated' | 'unauthenticated';
  session: Session | null;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  refreshSession(): Promise<Session>;
  apiFetch<T>(path: string, options?: RequestInit): Promise<T>;
  apiFetchBlob(path: string, options?: RequestInit): Promise<Blob>;
};
const Context = createContext<Auth | null>(null);

async function withRefreshLock<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request('rk-refresh', work) : work();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const current = useRef<Session | null>(null);
  const flight = useRef<Promise<Session> | null>(null);
  const loggingOut = useRef(false);
  const save = useCallback((value: Session | null) => {
    const previousUserId = current.current?.user.id;
    if (previousUserId && previousUserId !== value?.user.id) clearOpeningRituals(previousUserId);
    current.current = value;
    setSession(value);
    setReady(true);
  }, []);

  const refreshSession = useCallback(() => {
    if (!flight.current) {
      flight.current = withRefreshLock(() => request<Session>('/auth/refresh', { method: 'POST' }))
        .then(next => { save(next); return next; })
        .catch(err => { save(null); throw err; })
        .finally(() => { flight.current = null; });
    }
    return flight.current;
  }, [save]);

  useEffect(() => { void refreshSession().catch(() => {}); }, [refreshSession]);

  async function login(email: string, password: string) {
    await flight.current?.catch(() => {});
    save(await request<Session>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }));
  }
  async function logout() {
    if (loggingOut.current) return;
    loggingOut.current = true;
    try {
      await flight.current?.catch(() => {});
      await withRefreshLock(() => request<void>('/auth/logout', { method: 'POST' }));
    } finally {
      save(null);
      loggingOut.current = false;
    }
  }
  const authorized = useCallback(async function authorized<T>(
    send: (path: string, options?: RequestInit, token?: string) => Promise<T>, path: string, options?: RequestInit,
  ) {
    const token = current.current?.accessToken;
    try { return await send(path, options, token); }
    catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401 || path.startsWith('/auth/') ||
          loggingOut.current || !current.current) throw err;
      const next = current.current.accessToken !== token ? current.current : await refreshSession();
      return send(path, options, next.accessToken);
    }
  }, [refreshSession]);

  const apiFetch = useCallback(<T,>(path: string, options?: RequestInit) => authorized(request<T>, path, options), [authorized]);
  const apiFetchBlob = useCallback((path: string, options?: RequestInit) => authorized(requestBlob, path, options), [authorized]);
  return <Context.Provider value={{ session, status: !ready ? 'loading' : session ? 'authenticated' : 'unauthenticated',
    login, logout, refreshSession, apiFetch, apiFetchBlob }}>{children}</Context.Provider>;
}

export function useAuth() {
  const auth = useContext(Context);
  if (!auth) throw new Error('Missing AuthProvider');
  return auth;
}

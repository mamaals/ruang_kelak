'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, request, type Session } from './api-client';

type Auth = {
  status: 'loading' | 'authenticated' | 'unauthenticated';
  session: Session | null;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  apiFetch<T>(path: string, options?: RequestInit): Promise<T>;
};
const Context = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const current = useRef<Session | null>(null);
  const flight = useRef<Promise<Session> | null>(null);
  const save = useCallback((value: Session | null) => {
    current.current = value;
    setSession(value);
    setReady(true);
  }, []);

  const refreshSession = useCallback(() => {
    if (!flight.current) {
      const rotate = () => request<Session>('/auth/refresh', { method: 'POST' });
      const pending = (async (): Promise<Session> => navigator.locks
        ? await navigator.locks.request('rk-refresh', rotate) : rotate())();
      flight.current = pending.then(next => { save(next); return next; })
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
    await flight.current?.catch(() => {});
    await request<void>('/auth/logout', { method: 'POST' });
    save(null);
  }
  const apiFetch = useCallback(async function apiFetch<T>(path: string, options?: RequestInit) {
    const token = current.current?.accessToken;
    try { return await request<T>(path, options, token); }
    catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401 || path.startsWith('/auth/') || !current.current) throw err;
      const next = current.current.accessToken !== token ? current.current : await refreshSession();
      return request<T>(path, options, next.accessToken);
    }
  }, [refreshSession]);
  return <Context.Provider value={{ session, status: !ready ? 'loading' : session ? 'authenticated' : 'unauthenticated',
    login, logout, apiFetch }}>{children}</Context.Provider>;
}

export function useAuth() {
  const auth = useContext(Context);
  if (!auth) throw new Error('Missing AuthProvider');
  return auth;
}

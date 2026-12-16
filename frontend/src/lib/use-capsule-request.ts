'use client';

import { useEffect, useState } from 'react';
import { useAuth } from './auth-context';

type Result<T> = { data: T; error?: never } | { error: unknown; data?: never };
type Response<T> = { path: string; attempt: number; result: Result<T> };

export function useCapsuleRequest<T>(path: string | null, refreshKey = 0) {
  const { apiFetch } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<Response<T>>();

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    function save(result: Result<T>) {
      if (!controller.signal.aborted && path) setResponse({ path, attempt, result });
    }
    void apiFetch<T>(path, { signal: controller.signal })
      .then(data => save({ data }), error => save({ error }));
    return () => controller.abort();
  }, [apiFetch, path, attempt, refreshKey]);

  const result = response?.path === path && response.attempt === attempt ? response.result : undefined;
  return { result, retry: () => setAttempt(value => value + 1) };
}

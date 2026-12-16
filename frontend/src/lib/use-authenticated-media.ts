'use client';

import { useEffect, useState } from 'react';
import { useAuth } from './auth-context';

type MediaResult = { path: string; attempt: number } & ({ src: string; failed?: never } | { failed: true; src?: never });

export function useAuthenticatedMedia(path: string | null) {
  const { apiFetchBlob } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<MediaResult>();

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let src: string | undefined;
    void apiFetchBlob(path, { signal: controller.signal }).then(blob => {
      if (controller.signal.aborted) return;
      src = URL.createObjectURL(blob);
      setResult({ path, attempt, src });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ path, attempt, failed: true });
    });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [apiFetchBlob, path, attempt]);

  const current = result?.path === path && result.attempt === attempt ? result : undefined;
  return { src: current?.src, failed: current?.failed, retry: () => setAttempt(value => value + 1) };
}

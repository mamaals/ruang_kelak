'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import type { User } from '@/lib/api-client';

export function ProtectedPage({ children }: { children: (user: User) => ReactNode }) {
  const { session, status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login');
  }, [router, status]);

  if (!session) return <main className="page loading" role="status">Checking your session…</main>;
  return children(session.user);
}

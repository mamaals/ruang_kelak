'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Wordmark } from '@/components/public-header';
import { useAuth } from '@/lib/auth-context';
import { errorMessage } from '@/lib/api-client';

export default function Workspace() {
  const { session, status, logout } = useAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (status === 'unauthenticated') router.replace('/login'); }, [status, router]);
  if (!session) return <main className="page loading" role="status">Memeriksa sesi…</main>;
  async function leave() {
    setBusy(true);
    try { await logout(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return <div className="workspace"><aside><Wordmark /><ul aria-label="Koleksi">
    <li aria-current="page">Semua kapsul</li><li>Kapsul saya</li><li>Dibagikan kepada saya</li><li>Undangan</li>
  </ul><section className="account"><strong>{session.user.name}</strong><p>{session.user.email}</p>
    <button className="outline" onClick={leave} disabled={busy}>{busy ? 'Memproses…' : 'Keluar'}</button>
    {error && <p role="alert">{error}</p>}</section></aside><main>
    <h1>Semua kapsul</h1><section className="empty"><h2>Belum ada kapsul</h2><p>Cerita yang kamu simpan akan muncul di sini.</p></section>
  </main></div>;
}

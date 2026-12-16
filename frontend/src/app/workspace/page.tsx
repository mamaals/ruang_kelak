'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { CapsuleDialog } from '@/components/capsule-dialog';
import { CapsuleNameForm } from '@/components/capsule-name-form';
import { ProtectedPage } from '@/components/protected-page';
import { Wordmark } from '@/components/public-header';
import { errorMessage, type User } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  capsuleErrorMessage, formatCapsuleDate, openingLabel, roleLabels, scopeLabels, sortLabels, statusLabels,
  type CapsuleList, type CapsuleResponse, type CapsuleScope, type CapsuleSort, type CapsuleStatus,
} from '@/lib/capsules';
import { useCapsuleRequest } from '@/lib/use-capsule-request';

type View = CapsuleScope | 'invitations';
const defaultSort: CapsuleSort = 'updatedAt:desc';

export default function WorkspacePage() {
  return <ProtectedPage>{user => <Workspace key={user.id} user={user} />}</ProtectedPage>;
}

function Workspace({ user }: { user: User }) {
  const router = useRouter();
  const { apiFetch, logout } = useAuth();
  const [view, setView] = useState<View>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [searchError, setSearchError] = useState('');
  const [status, setStatus] = useState<CapsuleStatus | ''>('');
  const [sort, setSort] = useState<CapsuleSort>(defaultSort);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  const params = new URLSearchParams({ scope: view, page: String(page), sort });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  const { result, retry } = useCapsuleRequest<CapsuleList>(view === 'invitations' ? null : '/capsules?' + params);
  const data = result?.data;
  const pageOutOfRange = data && data.items.length === 0 && data.pagination.total > 0;
  const hasFilters = Boolean(search || status);

  function chooseView(next: View) {
    setView(next);
    setPage(1);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = searchInput.trim();
    if ([...value].length > 120) {
      setSearchError('Gunakan paling banyak 120 karakter.');
      return;
    }
    setSearchError('');
    setSearch(value);
    setPage(1);
  }

  function clearSearch() {
    setSearchInput('');
    setSearch('');
    setSearchError('');
    setPage(1);
  }

  async function leave() {
    setLeaving(true);
    setLogoutError('');
    try { await logout(); }
    catch (err) { setLogoutError(errorMessage(err)); }
    finally { setLeaving(false); }
  }

  async function create(title: string) {
    setSaving(true);
    try {
      const { capsule } = await apiFetch<CapsuleResponse>('/capsules', {
        method: 'POST', body: JSON.stringify({ title }),
      });
      setCreating(false);
      router.push('/capsules/' + capsule.id);
    } finally { setSaving(false); }
  }

  return (
    <div className="workspace">
      <aside>
        <Wordmark />
        <nav className="workspace-views" aria-label="Tampilan kapsul">
          {Object.entries(scopeLabels).map(([scope, label]) => (
            <button key={scope} type="button" aria-current={view === scope ? 'page' : undefined}
              onClick={() => chooseView(scope as CapsuleScope)}>{label}</button>
          ))}
          <button type="button" aria-current={view === 'invitations' ? 'page' : undefined}
            onClick={() => chooseView('invitations')}>Undangan</button>
        </nav>
        <section className="account" aria-label="Akun">
          <div><strong>{user.name}</strong><p>{user.email}</p></div>
          <button className="outline" onClick={leave} disabled={leaving}>{leaving ? 'Memproses…' : 'Keluar'}</button>
          {logoutError && <p role="alert" className="error">{logoutError}</p>}
        </section>
      </aside>
      <main className="workspace-main">
        <header className="capsule-heading">
          <h1>{view === 'invitations' ? 'Undangan' : scopeLabels[view]}</h1>
          {view !== 'invitations' && <button className="button" onClick={() => setCreating(true)}>Buat kapsul</button>}
        </header>
        {view === 'invitations' ? <section className="empty"><p>Undangan akan tersedia saat fitur berbagi hadir.</p></section> : <>
          <div className="capsule-toolbar">
            <form className="capsule-search" onSubmit={submitSearch} role="search">
              <label>
                Cari judul
                <input type="search" value={searchInput} onChange={event => setSearchInput(event.target.value)}
                  aria-describedby={searchError ? 'capsule-search-error' : undefined} />
              </label>
              <button type="submit" className="outline">Cari</button>
              {(search || searchInput) && <button type="button" className="text-action" onClick={clearSearch}>Bersihkan</button>}
              {searchError && <p id="capsule-search-error" role="alert">{searchError}</p>}
            </form>
            <label>
              Status
              <select value={status} onChange={event => { setStatus(event.target.value as CapsuleStatus | ''); setPage(1); }}>
                <option value="">Semua status</option>
                {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>
              Urutkan
              <select value={sort} onChange={event => { setSort(event.target.value as CapsuleSort); setPage(1); }}>
                {Object.entries(sortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          {!result && <p className="empty" role="status">Memuat kapsul…</p>}
          {result && 'error' in result && <div className="empty">
            <p className="error" role="alert">{capsuleErrorMessage(result.error)}</p>
            <button className="outline" onClick={retry}>Coba lagi</button>
          </div>}
          {data && <>
            {data.items.length > 0 ? (
              <table className="capsule-list" aria-label="Daftar kapsul">
                <thead><tr><th scope="col">Nama kapsul</th><th scope="col">Peran</th><th scope="col">Status</th>
                  <th scope="col">Pembukaan</th><th scope="col">Terakhir diubah</th></tr></thead>
                <tbody>{data.items.map(capsule => (
                  <tr key={capsule.id}>
                    <th scope="row"><Link href={'/capsules/' + capsule.id}>{capsule.title}</Link></th>
                    <td>{roleLabels[capsule.role]}</td>
                    <td><span className="capsule-badge" data-status={capsule.status}>{statusLabels[capsule.status]}</span></td>
                    <td>{openingLabel(capsule.openingSummary)}</td>
                    <td><time dateTime={capsule.updatedAt}>{formatCapsuleDate(capsule.updatedAt)}</time></td>
                  </tr>
                ))}</tbody>
              </table>
            ) : pageOutOfRange ? (
              <section className="empty capsule-empty">
                <h2>Halaman ini tidak lagi tersedia</h2>
                <button className="outline" onClick={() => setPage(data.pagination.totalPages)}>Kembali ke halaman terakhir</button>
              </section>
            ) : (
              <section className="empty capsule-empty">
                <h2>{hasFilters ? 'Tidak ada kapsul yang cocok' : view === 'shared' ? 'Belum ada kapsul yang dibagikan' : 'Belum ada kapsul'}</h2>
                {hasFilters ? <button className="outline" onClick={() => { clearSearch(); setStatus(''); setSort(defaultSort); }}>Reset filter</button>
                  : view !== 'shared' && data.pagination.total === 0 && <>
                    <p>Simpan cerita pertama Anda dalam sebuah kapsul.</p>
                    <button className="outline" onClick={() => setCreating(true)}>Buat kapsul</button>
                  </>}
              </section>
            )}
            {!pageOutOfRange && data.pagination.totalPages > 0 && (
              <nav className="capsule-pagination" aria-label="Halaman daftar kapsul">
                <button type="button" className="outline" disabled={!data.pagination.hasPrevPage}
                  onClick={() => setPage(value => Math.min(value - 1, data.pagination.totalPages))}>Sebelumnya</button>
                <p aria-live="polite">Halaman {data.pagination.page} dari {data.pagination.totalPages} (Total {data.pagination.total})</p>
                <button type="button" className="outline" disabled={!data.pagination.hasNextPage}
                  onClick={() => setPage(value => value + 1)}>Berikutnya</button>
              </nav>
            )}
          </>}
        </>}
      </main>
      {creating && <CapsuleDialog title="Buat kapsul" onClose={() => { if (!saving) setCreating(false); }}>
        <CapsuleNameForm submitLabel="Buat kapsul" busy={saving} onCancel={() => setCreating(false)} onSave={create} />
      </CapsuleDialog>}
    </div>
  );
}

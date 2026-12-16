'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { CapsuleTable } from '@/components/capsule-table';
import { CreateCapsuleModal } from '@/components/create-capsule-modal';
import { DeleteDraftDialog } from '@/components/delete-draft-dialog';
import { InvitationsPanel } from '@/components/invitations-panel';
import { ProtectedPage } from '@/components/protected-page';
import { WorkspaceSidebar, type WorkspaceView } from '@/components/workspace-sidebar';
import type { User } from '@/lib/api-client';
import {
  capsuleErrorMessage, scopeLabels, sortLabels, statusLabels,
  type CapsuleCounts, type CapsuleList, type CapsuleSort, type CapsuleStatus, type CapsuleSummary,
} from '@/lib/capsules';
import { useCapsuleRequest } from '@/lib/use-capsule-request';

const defaultSort: CapsuleSort = 'updatedAt:desc';

export default function WorkspacePage() {
  return <ProtectedPage>{user => <Workspace key={user.id} user={user} />}</ProtectedPage>;
}

function Workspace({ user }: { user: User }) {
  const [view, setView] = useState<WorkspaceView>('all');
  const [counts, setCounts] = useState<CapsuleCounts>();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [searchError, setSearchError] = useState('');
  const [status, setStatus] = useState<CapsuleStatus | ''>('');
  const [sort, setSort] = useState<CapsuleSort>(defaultSort);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<CapsuleSummary>();

  const params = new URLSearchParams({ scope: view === 'invitations' ? 'all' : view, page: String(page), sort });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  const { result, retry } = useCapsuleRequest<CapsuleList>(view === 'invitations' ? '/capsules?limit=1' : '/capsules?' + params);
  const data = result?.data;
  const pageOutOfRange = data && !data.items.length && data.pagination.total > 0;
  const hasFilters = Boolean(search || status);
  const heading = view === 'all' ? 'Your capsules' : view === 'invitations' ? 'Invitations' : scopeLabels[view];

  useEffect(() => { if (data) setCounts(data.counts); }, [data]);

  function chooseView(next: WorkspaceView) {
    setView(next);
    setPage(1);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = searchInput.trim();
    if ([...value].length > 120) {
      setSearchError('Use at most 120 characters.');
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

  return (
    <div className="workspace">
      <WorkspaceSidebar user={user} view={view} counts={data?.counts ?? counts} onView={chooseView} />
      <main className="workspace-main">
        <header className="workspace-heading">
          <h1>{heading}</h1>
          {view !== 'invitations' && <button className="button" onClick={() => setCreating(true)}>+ Create capsule</button>}
        </header>
        {view === 'invitations' ? <InvitationsPanel onResponded={accepted => {
          if (accepted) { clearSearch(); setStatus(''); chooseView('shared'); }
          retry();
        }} /> : <>
          <div className="capsule-toolbar">
            <form className="capsule-search" onSubmit={submitSearch} role="search">
              <label className="sr-only" htmlFor="capsule-search">Search capsules</label>
              <input id="capsule-search" type="search" placeholder="Search capsules..." value={searchInput}
                onChange={event => setSearchInput(event.target.value)} aria-describedby={searchError ? 'capsule-search-error' : undefined} />
              <button type="submit" className="outline">Search</button>
              {(search || searchInput) && <button type="button" className="text-action" onClick={clearSearch}>Clear</button>}
              {searchError && <p id="capsule-search-error" role="alert">{searchError}</p>}
            </form>
            <div className="capsule-selects">
              <select aria-label="Filter by status" value={status}
                onChange={event => { setStatus(event.target.value as CapsuleStatus | ''); setPage(1); }}>
                <option value="">All statuses</option>
                {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select aria-label="Sort capsules" value={sort}
                onChange={event => { setSort(event.target.value as CapsuleSort); setPage(1); }}>
                {Object.entries(sortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          {!result && <p className="empty" role="status">Loading capsules…</p>}
          {result && 'error' in result && <div className="empty">
            <p className="error" role="alert">{capsuleErrorMessage(result.error)}</p>
            <button className="outline" onClick={retry}>Try again</button>
          </div>}
          {data && <>
            <p className="capsule-total" aria-live="polite">{data.pagination.total} {data.pagination.total === 1 ? 'capsule' : 'capsules'}</p>
            {data.items.length > 0 ? <CapsuleTable items={data.items} onDelete={setDeleting} />
              : pageOutOfRange ? <section className="empty">
                <h2>This page is no longer available</h2>
                <button className="outline" onClick={() => setPage(data.pagination.totalPages)}>Go to last page</button>
              </section> : <section className="empty">
                <h2>{hasFilters ? 'No capsules match your filters' : view === 'shared' ? 'No shared capsules yet' : 'No capsules yet'}</h2>
                {hasFilters ? <button className="outline" onClick={() => { clearSearch(); setStatus(''); setSort(defaultSort); }}>Reset filters</button>
                  : view !== 'shared' && <button className="outline" onClick={() => setCreating(true)}>Create capsule</button>}
              </section>}
            {data.items.length > 0 && <CapsulePagination pagination={data.pagination} itemCount={data.items.length} onPage={setPage} />}
          </>}
        </>}
      </main>
      {creating && <CreateCapsuleModal onClose={() => setCreating(false)} />}
      {deleting && <DeleteDraftDialog capsule={deleting} onClose={() => setDeleting(undefined)}
        onDeleted={() => { setDeleting(undefined); retry(); }} />}
    </div>
  );
}

function CapsulePagination({ pagination, itemCount, onPage }: {
  pagination: CapsuleList['pagination'];
  itemCount: number;
  onPage: (page: number) => void;
}) {
  const { page, limit, total, hasPrevPage, hasNextPage } = pagination;
  const first = (page - 1) * limit + 1;
  return (
    <nav className="capsule-pagination" aria-label="Capsule pages">
      <p>Showing {first}–{first + itemCount - 1} of {total} {total === 1 ? 'capsule' : 'capsules'}</p>
      <div className="page-controls">
        <button type="button" aria-label="Previous page" disabled={!hasPrevPage} onClick={() => onPage(page - 1)}>‹</button>
        <span aria-label={'Page ' + page}>{page}</span>
        <button type="button" aria-label="Next page" disabled={!hasNextPage} onClick={() => onPage(page + 1)}>›</button>
      </div>
    </nav>
  );
}

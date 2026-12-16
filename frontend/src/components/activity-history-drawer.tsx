'use client';

import { useEffect, useRef, useState } from 'react';
import { activityLabel, activitySummary, type ActivityPage } from '@/lib/activity';
import { formatCapsuleDate } from '@/lib/capsules';
import { useCapsuleRequest } from '@/lib/use-capsule-request';

export function ActivityHistoryDrawer({ path, revision, onClose }: { path: string; revision: number; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(1);
  const { result, retry } = useCapsuleRequest<ActivityPage>(path + '/activity?page=' + page, revision);
  useEffect(() => { heading.current?.focus(); }, []);

  const data = result?.data;
  return <aside id="activity-history" className="editor-details activity-drawer" aria-labelledby="activity-heading"
    onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <header className="sharing-header">
      <h2 id="activity-heading" tabIndex={-1} ref={heading}>Activity history</h2>
      <button type="button" className="text-action" aria-label="Close activity history" onClick={onClose}>×</button>
    </header>
    {!result && <p role="status">Loading activity…</p>}
    {result?.error != null && <div>
      <p role="alert">Could not load activity history.</p>
      <button className="outline" type="button" onClick={retry}>Try again</button>
    </div>}
    {data && data.pagination.total === 0 && <p>No recorded activity yet.</p>}
    {data && data.pagination.total > 0 && <>
      <ol className="activity-entries" aria-label="Capsule activity">
        {data.items.map(item => {
          const summary = activitySummary(item);
          return <li key={item.id}>
            <strong>{activityLabel(item)}</strong>
            <p>{item.actorType === 'SYSTEM' ? 'System' : item.actor?.name ?? 'Former participant'}</p>
            {summary && <p>{summary}</p>}
            <time dateTime={item.createdAt}>{formatCapsuleDate(item.createdAt)}</time>
          </li>;
        })}
      </ol>
      <nav className="activity-pagination" aria-label="Activity pagination">
        <button className="outline" type="button" disabled={!data.pagination.hasPrevPage}
          onClick={() => setPage(value => value - 1)}>Previous</button>
        <span role="status">Page {page} of {data.pagination.totalPages}</span>
        <button className="outline" type="button" disabled={!data.pagination.hasNextPage}
          onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>
    </>}
  </aside>;
}

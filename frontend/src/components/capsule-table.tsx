import Link from 'next/link';
import { capsuleHref, formatCapsuleDate, monogram, openingLabel, roleLabels, type CapsuleSummary } from '@/lib/capsules';
import { CapsuleStatusBadge } from './capsule-status-badge';

export function CapsuleTable({ items, onDelete }: { items: CapsuleSummary[]; onDelete: (capsule: CapsuleSummary) => void }) {
  return (
    <div className="capsule-table-frame">
      <table className="capsule-table" role="table" aria-label="Capsules">
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">Name</th><th role="columnheader" scope="col">Your role</th>
          <th role="columnheader" scope="col">Status</th><th role="columnheader" scope="col">Opens on</th>
          <th role="columnheader" scope="col">Last updated</th><th role="columnheader" scope="col"><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody role="rowgroup">{items.map(capsule => (
          <tr key={capsule.id} role="row">
            <th role="rowheader" scope="row" className="capsule-cell-title">
              <div className="capsule-row-name">
                <span className="capsule-initial" aria-hidden="true">{monogram(capsule.title)}</span>
                <div className="min-w-0">
                  <Link href={capsuleHref(capsule.id)}>{capsule.title}</Link>
                  <p>{capsule.role === 'OWNER' && capsule.memberCount === 1 ? 'Personal capsule'
                    : 'Shared story · ' + capsule.memberCount + (capsule.memberCount === 1 ? ' member' : ' members')}</p>
                </div>
              </div>
            </th>
            <td role="cell">{roleLabels[capsule.role]}</td>
            <td role="cell"><CapsuleStatusBadge status={capsule.status} /></td>
            <td role="cell"><span className="mobile-cell-label">Opens on </span>{openingLabel(capsule.openingSummary)}</td>
            <td role="cell"><span className="mobile-cell-label">Last updated </span><time dateTime={capsule.updatedAt}>{formatCapsuleDate(capsule.updatedAt)}</time></td>
            <td role="cell" className="row-menu-cell">
              <details className="capsule-row-menu">
                <summary aria-label={'Actions for ' + capsule.title}>…</summary>
                <div className="row-menu">
                  <Link href={capsuleHref(capsule.id)}>Open capsule</Link>
                  {capsule.role === 'OWNER' && capsule.status === 'DRAFT' &&
                    <button type="button" onClick={() => onDelete(capsule)}>Delete draft</button>}
                </div>
              </details>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

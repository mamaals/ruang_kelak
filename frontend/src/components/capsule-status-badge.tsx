import { statusLabels, type CapsuleStatus } from '@/lib/capsules';

export function CapsuleStatusBadge({ status, uppercase = false }: { status: CapsuleStatus; uppercase?: boolean }) {
  return <span className="capsule-badge" data-status={status}>{uppercase ? status : statusLabels[status]}</span>;
}

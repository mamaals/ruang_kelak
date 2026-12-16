import { ApiError, errorMessage } from './api-client';

export const statusLabels = { DRAFT: 'Draft', SEALED: 'Sealed', UNLOCKED: 'Unlocked' };
export const roleLabels = { OWNER: 'Owner', COLLABORATOR: 'Collaborator', RECIPIENT: 'Recipient' };
export const scopeLabels = { all: 'All capsules', owned: 'My capsules', shared: 'Shared with me' };
export const sortLabels = {
  'updatedAt:desc': 'Last updated',
  'updatedAt:asc': 'Oldest updated',
  'createdAt:desc': 'Newest created',
  'createdAt:asc': 'Oldest created',
  'title:asc': 'Name A–Z',
  'title:desc': 'Name Z–A',
};

export type CapsuleStatus = keyof typeof statusLabels;
export type CapsuleScope = keyof typeof scopeLabels;
export type CapsuleSort = keyof typeof sortLabels;
export type CapsuleCounts = Record<CapsuleScope | 'invitations', number>;

export type CapsuleSummary = {
  id: string;
  title: string;
  status: CapsuleStatus;
  role: keyof typeof roleLabels;
  memberCount: number;
  openingSummary: { kind: 'UNSET' | 'TIME' | 'CONDITIONAL'; unlockAt: string | null };
  createdAt: string;
  updatedAt: string;
};
export type CapsuleDetail = CapsuleSummary & {
  scheduledSealAt: string | null;
  lastSealError: string | null;
  sealedAt: string | null;
  unlockedAt: string | null;
  capabilities: {
    canRename: boolean;
    canDelete: boolean;
    canManageSettings: boolean;
    canManageSharing: boolean;
    canEditStory: boolean;
    canLeave: boolean;
    canViewActivity: boolean;
  };
};
export type CapsuleResponse = { capsule: CapsuleDetail };
export type CapsuleList = {
  items: CapsuleSummary[];
  counts: CapsuleCounts;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
};

const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
export function formatCapsuleDate(value: string) {
  return dateTime.format(new Date(value));
}

export function openingLabel({ kind, unlockAt }: CapsuleSummary['openingSummary']) {
  if (kind === 'CONDITIONAL') return 'Conditional';
  if (kind === 'TIME' && unlockAt) return formatCapsuleDate(unlockAt);
  return 'Not set';
}

export function capsuleHref(id: string) {
  return '/capsules/' + encodeURIComponent(id);
}

export function monogram(value: string, fallback = 'C') {
  return value.trim()[Symbol.iterator]().next().value?.toUpperCase() || fallback;
}

export function capsuleErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'CAPSULE_REFERENCED_AS_DEPENDENCY') return 'Remove the dependencies that reference this capsule before deleting it.';
    if (error.code === 'CAPSULE_NOT_DRAFT') return 'Only draft capsules can be changed.';
    if (error.status === 403) return 'You do not have permission to change this capsule.';
    if (error.status === 404) return 'Capsule not found or you do not have access.';
  }
  return errorMessage(error);
}

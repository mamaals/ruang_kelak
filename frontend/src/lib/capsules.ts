import { ApiError, errorMessage } from './api-client';

export const statusLabels = { DRAFT: 'Draf', SEALED: 'Tersegel', UNLOCKED: 'Terbuka' };
export const roleLabels = { OWNER: 'Pemilik', COLLABORATOR: 'Kolaborator', RECIPIENT: 'Penerima' };
export const scopeLabels = { all: 'Semua kapsul', owned: 'Kapsul saya', shared: 'Dibagikan ke saya' };
export const sortLabels = {
  'updatedAt:desc': 'Terbaru diubah',
  'updatedAt:asc': 'Terlama diubah',
  'createdAt:desc': 'Terbaru dibuat',
  'createdAt:asc': 'Terlama dibuat',
  'title:asc': 'Judul A–Z',
  'title:desc': 'Judul Z–A',
};

export type CapsuleStatus = keyof typeof statusLabels;
export type CapsuleScope = keyof typeof scopeLabels;
export type CapsuleSort = keyof typeof sortLabels;

export type CapsuleSummary = {
  id: string;
  title: string;
  status: CapsuleStatus;
  role: keyof typeof roleLabels;
  openingSummary: { kind: 'UNSET' | 'TIME' | 'CONDITIONAL'; unlockAt: string | null };
  createdAt: string;
  updatedAt: string;
};
export type CapsuleDetail = CapsuleSummary & {
  scheduledSealAt: string | null;
  sealedAt: string | null;
  unlockedAt: string | null;
  capabilities: {
    canRename: boolean;
    canDelete: boolean;
    canManageSettings: boolean;
    canManageSharing: boolean;
    canEditStory: boolean;
  };
};
export type CapsuleResponse = { capsule: CapsuleDetail };
export type CapsuleList = {
  items: CapsuleSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
};

const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
export function formatCapsuleDate(value: string) {
  return dateTime.format(new Date(value));
}

export function openingLabel({ kind, unlockAt }: CapsuleSummary['openingSummary']) {
  if (kind === 'CONDITIONAL') return 'Bersyarat';
  if (kind === 'TIME' && unlockAt) return formatCapsuleDate(unlockAt);
  return 'Belum diatur';
}

export function capsuleErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'CAPSULE_NOT_DRAFT') return 'Perubahan hanya tersedia untuk kapsul berstatus draf.';
    if (error.status === 403) return 'Anda tidak memiliki izin untuk mengubah kapsul ini.';
    if (error.status === 404) return 'Kapsul tidak ditemukan atau Anda tidak memiliki akses.';
  }
  return errorMessage(error);
}

import { ApiError } from './api-client';
import type { CapsuleStatus } from './capsules';

export type ConditionType = 'GROUP_AND' | 'GROUP_OR' | 'TIME' | 'APPROVAL' | 'DEPENDENCY';
export type Policy =
  | { type: 'GROUP_AND' | 'GROUP_OR'; children: Policy[] }
  | { type: 'TIME'; unlockAt: string }
  | { type: 'APPROVAL'; requiredApprovals: number }
  | { type: 'DEPENDENCY'; dependencyCapsuleId?: string };
export type Progress = { id: string; type: ConditionType; satisfied: boolean; children?: Progress[]; unlockAt?: string;
  approvals?: number; requiredApprovals?: number; eligible?: boolean; alreadyApproved?: boolean;
  dependencyStatus?: 'LOCKED' | 'UNLOCKED'; dependencyTitle?: string };
export type Settings = {
  scheduledSealAt: string | null;
  lastSealError: string | null;
  policy: Policy | null;
  progress: Progress | null;
  hasEarlyOpeningRisk: boolean;
  canConfigure: boolean;
  prerequisites: { hasBlock: boolean; hasPolicy: boolean; validElectorate: boolean; readyToSeal: boolean; reason: string | null } | null;
};
export type DependencyCandidate = { id: string; title: string; status: CapsuleStatus };

const messages: Record<string, string> = {
  VALIDATION_ERROR: 'Check the condition fields and enter an opening time after the scheduled seal.',
  EARLY_OPENING_CONFIRMATION_REQUIRED: 'Confirm that this policy can open before the configured date.',
  CYCLE_DETECTED: 'This dependency would create a cycle between capsules.',
  FORBIDDEN: 'You do not have permission for this action.',
  NOT_FOUND: 'This capsule or condition is no longer available.',
  CAPSULE_NOT_DRAFT: 'This capsule is already read-only.',
  CAPSULE_ALREADY_SEALED: 'This capsule has already been sealed.',
  CAPSULE_NOT_SEALED: 'Approvals are only accepted while the capsule is sealed.',
  SEAL_PREREQUISITES_UNMET: 'Check the story and opening policy requirements before sealing.',
};

export function lifecycleError(error: unknown) {
  if (error instanceof ApiError && messages[error.code]) return messages[error.code];
  return error instanceof Error && !(error instanceof ApiError) ? error.message : 'Could not complete this action. Try again.';
}

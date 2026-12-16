import { ApiError } from './api-client';
import { capsuleErrorMessage, type CapsuleStatus } from './capsules';

type InvitationSummary = { id: string; role: 'COLLABORATOR' | 'RECIPIENT'; expiresAt: string; createdAt: string };
export type OutgoingInvitation = InvitationSummary & { email: string; status: 'PENDING' };
export type IncomingInvitation = InvitationSummary & {
  capsuleId: string; capsuleTitle: string; capsuleStatus: CapsuleStatus;
  inviter: { id: string; name: string };
};
export type Member = {
  id: string; userId: string; name: string; role: 'COLLABORATOR'; email?: string; joinedAt: string;
};
export type People = { owner: { id: string; name: string; role: 'OWNER' }; members: Member[] };
export type Recipient = { id: string; email: string; name: string | null; userId: string | null; status: 'ACTIVE' };

const messages: Record<string, string> = {
  ALREADY_MEMBER: 'This person is already a member.',
  INVITATION_ALREADY_PENDING: 'An invitation is already pending for this address.',
  INVITATION_EXPIRED: 'This invitation has expired.',
  INVITATION_NOT_PENDING: 'This invitation has already been answered or revoked.',
  DUPLICATE_GRANT: 'This email is already designated as a recipient.',
  CAPSULE_NOT_DRAFT: 'Sharing can only change while the capsule is a draft.',
  OWNER_CANNOT_LEAVE: 'The owner cannot leave this capsule.',
  RATE_LIMIT_EXCEEDED: 'You have reached the invitation limit. Try again later.',
};

export function sharingErrorMessage(error: unknown) {
  if (error instanceof ApiError)
    return messages[error.code] ?? (error.code === 'VALIDATION_ERROR' ? error.message : capsuleErrorMessage(error));
  return capsuleErrorMessage(error);
}

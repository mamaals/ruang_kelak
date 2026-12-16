import { Prisma } from '@prisma/client';

export function actionableInvitations(userId: string, email: string | undefined, now: Date): Prisma.InvitationWhereInput {
  return {
    status: 'PENDING', role: 'COLLABORATOR', expiresAt: { gt: now }, capsule: { status: 'DRAFT' },
    OR: [{ inviteeUserId: userId }, ...(email ? [{ inviteeEmail: email }] : [])],
  };
}

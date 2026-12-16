import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiError } from '../../common/errors';

export type CapsuleRole = 'OWNER' | 'COLLABORATOR' | 'RECIPIENT';
export type CapsuleAction = 'view' | 'readStory' | 'editStory' | 'viewMembers' | 'viewSharing' | 'viewActivity' | 'rename' | 'delete' | 'manageSharing' | 'manageSettings';
export type AuthzCapsule = { id: string; ownerId: string; status: 'DRAFT' | 'SEALED' | 'UNLOCKED' };
export type CapsuleCapabilities = {
  canRename: boolean; canDelete: boolean; canManageSettings: boolean; canManageSharing: boolean;
  canEditStory: boolean; canLeave: boolean; canViewActivity: boolean;
};

type RoleRelations = { isActiveMember?: boolean; isActiveRecipient?: boolean };

export function recipientAccess(userId: string, email?: string): Prisma.CapsuleRecipientWhereInput {
  return { status: 'ACTIVE', OR: [{ userId }, ...(email ? [{ recipientEmail: email }] : [])] };
}

export function sharedCapsuleAccess(userId: string, email?: string): Prisma.CapsuleWhereInput {
  return {
    ownerId: { not: userId },
    OR: [{ members: { some: { userId, status: 'ACTIVE' } } },
      { status: { in: ['SEALED', 'UNLOCKED'] }, recipients: { some: recipientAccess(userId, email) } }],
  };
}

export function visibleCapsuleAccess(userId: string, email?: string): Prisma.CapsuleWhereInput {
  return { OR: [{ ownerId: userId }, sharedCapsuleAccess(userId, email)] };
}

@Injectable()
export class CapsuleAuthzService {
  resolveRole(capsule: AuthzCapsule, userId: string, relations?: RoleRelations): CapsuleRole | null {
    if (capsule.ownerId === userId) return 'OWNER';
    if (relations?.isActiveMember) return 'COLLABORATOR';
    if (capsule.status !== 'DRAFT' && relations?.isActiveRecipient) return 'RECIPIENT';
    return null;
  }

  authorize(capsule: AuthzCapsule | null | undefined, userId: string, action: CapsuleAction, relations?: RoleRelations): CapsuleRole {
    const role = capsule ? this.resolveRole(capsule, userId, relations) : null;
    if (!capsule || !role) throw new ApiError('NOT_FOUND', 'Capsule not found', 404);
    if (action === 'view') return role;
    if (action === 'viewActivity') {
      if (role === 'RECIPIENT' && capsule.status !== 'UNLOCKED') throw new ApiError('FORBIDDEN', 'Access denied', 403);
      return role;
    }
    if (action === 'readStory') {
      if (capsule.status === 'SEALED') throw new ApiError('STORY_SEALED', 'Capsule content is locked while sealed', 403);
      return role;
    }
    if (role !== 'OWNER' && (role !== 'COLLABORATOR' || (action !== 'editStory' && action !== 'viewMembers')))
      throw new ApiError('FORBIDDEN', 'Access denied', 403);
    if (action !== 'viewMembers' && action !== 'viewSharing' && capsule.status !== 'DRAFT')
      throw new ApiError('CAPSULE_NOT_DRAFT', 'Only draft capsules can be changed', 409);
    return role;
  }

  async authorizeForUser(tx: Prisma.TransactionClient, capsule: AuthzCapsule | null | undefined, userId: string, action: CapsuleAction) {
    if (!capsule || capsule.ownerId === userId) return this.authorize(capsule, userId, action);
    const member = await tx.capsuleMember.findUnique({
      where: { capsuleId_userId: { capsuleId: capsule.id, userId } }, select: { status: true },
    });
    const isActiveMember = member?.status === 'ACTIVE';
    let isActiveRecipient = false;
    if (!isActiveMember && capsule.status !== 'DRAFT') {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      isActiveRecipient = !!await tx.capsuleRecipient.findFirst({
        where: { capsuleId: capsule.id, ...recipientAccess(userId, user?.email) }, select: { id: true },
      });
    }
    return this.authorize(capsule, userId, action, { isActiveMember, isActiveRecipient });
  }

  capabilities(role: CapsuleRole, status: AuthzCapsule['status']): CapsuleCapabilities {
    const draft = status === 'DRAFT';
    const ownerCanEdit = draft && role === 'OWNER';
    return {
      canRename: ownerCanEdit, canDelete: ownerCanEdit, canManageSettings: ownerCanEdit, canManageSharing: ownerCanEdit,
      canEditStory: draft && role !== 'RECIPIENT', canLeave: draft && role === 'COLLABORATOR',
      canViewActivity: role !== 'RECIPIENT' || status === 'UNLOCKED',
    };
  }
}

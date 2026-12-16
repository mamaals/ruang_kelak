import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/errors';

export type CapsuleRole = 'OWNER' | 'COLLABORATOR' | 'RECIPIENT';
export type CapsuleAction = 'view' | 'readStory' | 'editStory' | 'rename' | 'delete';
export type AuthzCapsule = { id: string; ownerId: string; status: 'DRAFT' | 'SEALED' | 'UNLOCKED' };
export type CapsuleCapabilities = {
  canRename: boolean; canDelete: boolean; canManageSettings: boolean; canManageSharing: boolean; canEditStory: boolean;
};

/** Single place that decides who may see or change a capsule. Later phases extend `resolveRole` only. */
@Injectable()
export class CapsuleAuthzService {
  /** Phase 2 has owners only. Phase 4 adds collaborator and recipient membership here. */
  resolveRole(capsule: AuthzCapsule, userId: string): CapsuleRole | null {
    return capsule.ownerId === userId ? 'OWNER' : null;
  }

  authorize(capsule: AuthzCapsule | null | undefined, userId: string, action: CapsuleAction): CapsuleRole {
    const role = capsule ? this.resolveRole(capsule, userId) : null;
    if (!capsule || !role) throw new ApiError('NOT_FOUND', 'Capsule not found', 404);
    if (action === 'view') return role;
    if (action === 'readStory') {
      if (capsule.status === 'SEALED') throw new ApiError('STORY_SEALED', 'Capsule content is locked while sealed', 403);
      if (capsule.status === 'DRAFT' && role === 'RECIPIENT') throw new ApiError('NOT_FOUND', 'Capsule not found', 404);
      return role;
    }
    if (role !== 'OWNER' && (action !== 'editStory' || role !== 'COLLABORATOR')) {
      throw new ApiError('FORBIDDEN', 'Access denied', 403);
    }
    if (capsule.status !== 'DRAFT') throw new ApiError('CAPSULE_NOT_DRAFT', 'Only draft capsules can be changed', 409);
    return role;
  }

  capabilities(role: CapsuleRole, status: AuthzCapsule['status']): CapsuleCapabilities {
    const editable = role === 'OWNER' && status === 'DRAFT';
    return { canRename: editable, canDelete: editable, canManageSettings: editable, canManageSharing: editable, canEditStory: status === 'DRAFT' && (role === 'OWNER' || role === 'COLLABORATOR') };
  }
}

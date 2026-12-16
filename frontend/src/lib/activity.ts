const activityLabels = {
  CAPSULE_CREATED: 'Created the capsule',
  CAPSULE_RENAMED: 'Renamed the capsule',
  BLOCK_CREATED: 'Added a memory block',
  BLOCK_UPDATED: 'Edited a memory block',
  BLOCK_REORDERED: 'Moved a memory block',
  BLOCK_DELETED: 'Deleted a memory block',
  INVITATION_SENT: 'Sent an invitation',
  INVITATION_REVOKED: 'Revoked an invitation',
  INVITATION_ACCEPTED: 'Accepted an invitation',
  INVITATION_DECLINED: 'Declined an invitation',
  MEMBER_REMOVED: 'Removed a collaborator',
  MEMBER_LEFT: 'Left the capsule',
  RECIPIENT_GRANTED: 'Designated a recipient',
  RECIPIENT_REVOKED: 'Revoked a recipient grant',
  SETTINGS_UPDATED: 'Updated schedule settings',
  CAPSULE_SEALED: 'Sealed the capsule',
  APPROVAL_RECORDED: 'Approved opening',
  CAPSULE_UNLOCKED: 'Unlocked the capsule',
} as const;

type ActivityItem = {
  id: string;
  action: keyof typeof activityLabels;
  actorType: 'USER' | 'SYSTEM';
  actor: { id: string; name: string } | null;
  metadata: {
    blockType?: 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO';
    oldPosition?: number;
    newPosition?: number;
    oldTitle?: string;
    newTitle?: string;
    hasScheduledSeal?: boolean;
    policyConfigured?: boolean;
  };
  createdAt: string;
};

export type ActivityPage = { items: ActivityItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean } };

export function activityLabel(item: ActivityItem) { return activityLabels[item.action]; }

export function activitySummary(item: ActivityItem) {
  const { blockType, oldPosition, newPosition, oldTitle, newTitle, hasScheduledSeal, policyConfigured } = item.metadata;
  if (item.action === 'CAPSULE_RENAMED' && oldTitle && newTitle) return '“' + oldTitle + '” → “' + newTitle + '”';
  if (item.action === 'BLOCK_REORDERED' && oldPosition !== undefined && newPosition !== undefined)
    return 'Position ' + (oldPosition + 1) + ' → ' + (newPosition + 1);
  if (item.action === 'SETTINGS_UPDATED') {
    return (hasScheduledSeal ? 'Automatic sealing scheduled' : 'Automatic sealing off') + ' · ' +
      (policyConfigured ? 'Opening policy configured' : 'Opening policy cleared');
  }
  if (blockType) return blockType[0] + blockType.slice(1).toLowerCase();
  return '';
}

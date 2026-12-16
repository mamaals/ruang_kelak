import { CapsuleAuthzService, type CapsuleAction } from './capsule-authz.service';

const authz = new CapsuleAuthzService();
const draft = { id: 'c', ownerId: 'owner', status: 'DRAFT' as const };
const member = { isActiveMember: true };
const recipient = { isActiveRecipient: true };

describe('CapsuleAuthzService', () => {
  it('hides missing and unrelated capsules', () => {
    for (const capsule of [null, undefined, draft])
      expect(() => authz.authorize(capsule, 'stranger', 'view')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('allows owner mutations only on drafts', () => {
    for (const action of ['rename', 'delete', 'manageSharing'] as const) {
      expect(authz.authorize(draft, 'owner', action)).toBe('OWNER');
      for (const status of ['SEALED', 'UNLOCKED'] as const)
        expect(() => authz.authorize({ ...draft, status }, 'owner', action)).toThrow(
          expect.objectContaining({ code: 'CAPSULE_NOT_DRAFT', status: 409 }));
    }
    expect(authz.authorize({ ...draft, status: 'SEALED' }, 'owner', 'viewSharing')).toBe('OWNER');
  });

  it('lets active members edit and view members without owner management rights', () => {
    for (const action of ['view', 'viewMembers', 'readStory', 'editStory'] as const)
      expect(authz.authorize(draft, 'editor', action, member)).toBe('COLLABORATOR');
    for (const action of ['rename', 'delete', 'manageSharing', 'viewSharing'] as const)
      expect(() => authz.authorize(draft, 'editor', action, member)).toThrow(expect.objectContaining({ status: 403 }));
    expect(authz.authorize(draft, 'editor', 'view', { ...member, ...recipient })).toBe('COLLABORATOR');
  });

  it('hides draft recipients across permissions and gives sealed/unlocked recipients limited access', () => {
    const actions: CapsuleAction[] = ['view', 'readStory', 'editStory', 'viewMembers', 'viewSharing', 'rename', 'delete', 'manageSharing'];
    for (const action of actions)
      expect(() => authz.authorize(draft, 'reader', action, recipient)).toThrow(expect.objectContaining({ status: 404 }));
    const sealed = { ...draft, status: 'SEALED' } as const;
    expect(authz.authorize(sealed, 'reader', 'view', recipient)).toBe('RECIPIENT');
    expect(() => authz.authorize(sealed, 'reader', 'readStory', recipient)).toThrow(expect.objectContaining({ code: 'STORY_SEALED' }));
    const opened = { ...draft, status: 'UNLOCKED' } as const;
    expect(authz.authorize(opened, 'reader', 'readStory', recipient)).toBe('RECIPIENT');
    expect(() => authz.authorize(opened, 'reader', 'editStory', recipient)).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => authz.authorize(opened, 'editor', 'editStory', member)).toThrow(expect.objectContaining({ status: 409 }));
  });

  it('projects draft capabilities from the effective role', () => {
    const owner = (value: boolean) => ({ canRename: value, canDelete: value, canManageSettings: value,
      canManageSharing: value, canEditStory: value, canLeave: false, canViewActivity: true });
    expect(authz.capabilities('OWNER', 'DRAFT')).toEqual(owner(true));
    expect(authz.capabilities('OWNER', 'SEALED')).toEqual(owner(false));
    expect(authz.capabilities('OWNER', 'UNLOCKED')).toEqual(owner(false));
    expect(authz.capabilities('COLLABORATOR', 'DRAFT')).toEqual({ ...owner(false), canEditStory: true, canLeave: true });
    expect(authz.capabilities('RECIPIENT', 'UNLOCKED')).toEqual(owner(false));
  });
});

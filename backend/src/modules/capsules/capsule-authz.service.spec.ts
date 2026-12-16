import { CapsuleAuthzService } from './capsule-authz.service';

const authz = new CapsuleAuthzService();
const draft = { id: 'c', ownerId: 'owner', status: 'DRAFT' as const };

describe('CapsuleAuthzService', () => {
  it('hides missing and unrelated capsules behind 404', () => {
    for (const capsule of [null, undefined, draft])
      expect(() => authz.authorize(capsule, 'stranger', 'view')).toThrow(expect.objectContaining({ code: 'NOT_FOUND', status: 404 }));
    expect(() => authz.authorize(draft, 'stranger', 'delete')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('lets the owner view and change drafts', () => {
    for (const action of ['view', 'rename', 'delete'] as const)
      expect(authz.authorize(draft, 'owner', action)).toBe('OWNER');
  });

  it('rejects owner changes on sealed and unlocked capsules with 409 but still allows viewing', () => {
    for (const status of ['SEALED', 'UNLOCKED'] as const) {
      const capsule = { ...draft, status };
      expect(authz.authorize(capsule, 'owner', 'view')).toBe('OWNER');
      for (const action of ['rename', 'delete'] as const)
        expect(() => authz.authorize(capsule, 'owner', action)).toThrow(expect.objectContaining({ code: 'CAPSULE_NOT_DRAFT', status: 409 }));
    }
  });

  it('returns 403 for a related non-owner who tries to change a capsule', () => {
    jest.spyOn(authz, 'resolveRole').mockReturnValueOnce('COLLABORATOR').mockReturnValueOnce('RECIPIENT').mockReturnValueOnce('COLLABORATOR');
    expect(authz.authorize(draft, 'friend', 'view')).toBe('COLLABORATOR');
    expect(() => authz.authorize(draft, 'friend', 'rename')).toThrow(expect.objectContaining({ code: 'FORBIDDEN', status: 403 }));
    expect(() => authz.authorize(draft, 'friend', 'delete')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });

  it('applies story permissions independently of capsule metadata permissions', () => {
    const related = jest.spyOn(authz, 'resolveRole').mockImplementation((_capsule, user) =>
      user === 'owner' ? 'OWNER' : user === 'editor' ? 'COLLABORATOR' : user === 'recipient' ? 'RECIPIENT' : null);
    try {
      expect(authz.authorize(draft, 'editor', 'readStory')).toBe('COLLABORATOR');
      expect(authz.authorize(draft, 'editor', 'editStory')).toBe('COLLABORATOR');
      expect(() => authz.authorize(draft, 'recipient', 'readStory')).toThrow(expect.objectContaining({ status: 404 }));
      expect(() => authz.authorize(draft, 'recipient', 'editStory')).toThrow(expect.objectContaining({ status: 403 }));
      const sealed = { ...draft, status: 'SEALED' } as const;
      for (const user of ['owner', 'editor', 'recipient'])
        expect(() => authz.authorize(sealed, user, 'readStory')).toThrow(expect.objectContaining({ code: 'STORY_SEALED' }));
      expect(() => authz.authorize(sealed, 'stranger', 'readStory')).toThrow(expect.objectContaining({ status: 404 }));
      const opened = { ...draft, status: 'UNLOCKED' } as const;
      expect(authz.authorize(opened, 'recipient', 'readStory')).toBe('RECIPIENT');
      expect(() => authz.authorize(opened, 'editor', 'editStory')).toThrow(expect.objectContaining({ status: 409 }));
    } finally { related.mockRestore(); }
  });

  it('projects capabilities from role and status', () => {
    const all = (value: boolean) => ({ canRename: value, canDelete: value, canManageSettings: value, canManageSharing: value, canEditStory: value });
    expect(authz.capabilities('OWNER', 'DRAFT')).toEqual(all(true));
    expect(authz.capabilities('OWNER', 'SEALED')).toEqual(all(false));
    expect(authz.capabilities('OWNER', 'UNLOCKED')).toEqual(all(false));
    expect(authz.capabilities('COLLABORATOR', 'DRAFT')).toEqual({ ...all(false), canEditStory: true });
  });
});

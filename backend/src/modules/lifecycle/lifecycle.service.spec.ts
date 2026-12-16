import { conditionSatisfied } from './lifecycle.service';
import { StoredNode } from './policy-store';

it('evaluates inclusive time, persisted thresholds, and dependency facts inside nested groups', () => {
  const now = new Date('2030-06-01T00:00:00Z');
  const time: StoredNode = { id: 'time', type: 'TIME', unlockAt: now };
  const approval: StoredNode = { id: 'approval', type: 'APPROVAL', requiredApprovals: 2, electorate: ['one', 'two'], approvedBy: ['one'] };
  const dependency: StoredNode = { id: 'dependency', type: 'DEPENDENCY', dependencyCapsuleId: 'target', opened: false };
  const root: StoredNode = { id: 'root', type: 'GROUP_AND', children: [time,
    { id: 'branch', type: 'GROUP_OR', children: [approval, dependency] }] };
  expect(conditionSatisfied(root, now)).toBe(false);
  approval.approvedBy.push('two');
  expect(conditionSatisfied(root, new Date(now.getTime() - 1))).toBe(false);
  expect(conditionSatisfied(root, now)).toBe(true);
  approval.approvedBy.length = 0;
  dependency.opened = true;
  expect(conditionSatisfied(root, now)).toBe(true);
});

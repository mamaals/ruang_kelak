import { evaluatePolicyTree, futureDate, hasEarlyOpeningRisk, parsePolicy, PolicyNode } from './unlock-policy';

const now = new Date('2030-06-01T00:00:00Z');
const timestamp = '2030-06-03T08:00:00+07:00';
const time = { type: 'TIME', unlockAt: timestamp };
const vote = { type: 'APPROVAL', requiredApprovals: 2 };

it('requires a valid timezone-aware date later than the current time and seal', () => {
  expect(futureDate(timestamp, now, 'Opening').toISOString()).toBe('2030-06-03T01:00:00.000Z');
  for (const value of [null, '2030-06-03', '2030-06-03T08:00:00', '2030-02-31T08:00:00Z', now.toISOString()]) {
    expect(() => futureDate(value, now, 'Opening')).toThrow();
  }
  expect(() => parsePolicy(time, now, new Date(timestamp))).toThrow('Opening time must be after the scheduled seal');
});

it('requires explicit early opening only when the tree can pass with every TIME leaf false', () => {
  const or = parsePolicy({ type: 'GROUP_OR', children: [time, vote] }, now, null);
  const and = parsePolicy({ type: 'GROUP_AND', children: [time, orToRaw()] }, now, null);
  expect(hasEarlyOpeningRisk(or)).toBe(true);
  expect(hasEarlyOpeningRisk(and)).toBe(false);
  expect(hasEarlyOpeningRisk(parsePolicy(vote, now, null))).toBe(false);
  expect(evaluatePolicyTree(or, leaf => leaf.type === 'APPROVAL')).toBe(true);
  expect(evaluatePolicyTree(and, leaf => leaf.type === 'APPROVAL')).toBe(false);
});

function orToRaw() { return { type: 'GROUP_OR', children: [time, vote] }; }

it('rejects foreign fields, invalid leaf payloads and oversized trees', () => {
  const deep = (depth: number): unknown => depth === 0 ? time : { type: 'GROUP_AND', children: [deep(depth - 1)] };
  const invalid = [
    null, { type: 'UNKNOWN' }, { ...time, approved: true }, { type: 'GROUP_AND', children: [] },
    { ...vote, requiredApprovals: 0 }, { ...vote, requiredApprovals: 2.1 }, { type: 'DEPENDENCY', dependencyCapsuleId: 'invalid' },
    deep(5), { type: 'GROUP_OR', children: Array(25).fill(vote) },
  ];
  for (const payload of invalid) expect(() => parsePolicy(payload, now, null)).toThrow();
  const bounded = parsePolicy({ type: 'GROUP_AND', children: Array(24).fill(vote) }, now, null) as Extract<PolicyNode, { children: PolicyNode[] }>;
  expect(bounded.children).toHaveLength(24);
});

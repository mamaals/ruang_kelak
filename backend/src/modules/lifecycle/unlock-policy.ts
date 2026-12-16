import { isISO8601, isUUID } from 'class-validator';
import { ApiError } from '../../common/errors';

export type GroupType = 'GROUP_AND' | 'GROUP_OR';
export type PolicyNode =
  | { type: GroupType; children: PolicyNode[] }
  | { type: 'TIME'; unlockAt: Date }
  | { type: 'APPROVAL'; requiredApprovals: number }
  | { type: 'DEPENDENCY'; dependencyCapsuleId: string };

export const MAX_POLICY_DEPTH = 5;
export const MAX_POLICY_NODES = 25;
const invalid = (message: string) => new ApiError('VALIDATION_ERROR', message, 400);

export function futureDate(value: unknown, now: Date, name: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ||
      !isISO8601(value, { strict: true, strictSeparator: true })) {
    throw invalid(name + ' must be an ISO date and time with a timezone.');
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date <= now) throw invalid(name + ' must be in the future.');
  return date;
}

function only(record: Record<string, unknown>, field: string) {
  if (Object.keys(record).some(key => key !== 'type' && key !== field))
    throw invalid('A condition contains fields that do not match its type.');
}

export function parsePolicy(value: unknown, now: Date, scheduledSealAt: Date | null): PolicyNode {
  let count = 0;
  function visit(raw: unknown, depth: number): PolicyNode {
    if (++count > MAX_POLICY_NODES || depth > MAX_POLICY_DEPTH) throw invalid('The opening policy is too large or nested too deeply.');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid('Invalid opening condition.');
    const node = raw as Record<string, unknown>;
    switch (node.type) {
      case 'GROUP_AND':
      case 'GROUP_OR':
        only(node, 'children');
        if (!Array.isArray(node.children) || !node.children.length) throw invalid('An AND or OR group needs at least one condition.');
        return { type: node.type, children: node.children.map(child => visit(child, depth + 1)) };
      case 'TIME': {
        only(node, 'unlockAt');
        const unlockAt = futureDate(node.unlockAt, now, 'Opening time');
        if (scheduledSealAt && unlockAt <= scheduledSealAt) throw invalid('Opening time must be after the scheduled seal.');
        return { type: node.type, unlockAt };
      }
      case 'APPROVAL':
        only(node, 'requiredApprovals');
        if (typeof node.requiredApprovals !== 'number' || !Number.isInteger(node.requiredApprovals) ||
            node.requiredApprovals < 1 || node.requiredApprovals > 2_147_483_647) throw invalid('Enter a valid approval threshold.');
        return { type: node.type, requiredApprovals: node.requiredApprovals };
      case 'DEPENDENCY':
        only(node, 'dependencyCapsuleId');
        if (typeof node.dependencyCapsuleId !== 'string' || !isUUID(node.dependencyCapsuleId))
          throw invalid('Select a valid capsule dependency.');
        return { type: node.type, dependencyCapsuleId: node.dependencyCapsuleId.toLowerCase() };
      default:
        throw invalid('Unknown opening condition type.');
    }
  }
  return visit(value, 1);
}

type Expression<T> = { type: GroupType; children: T[] } | { type: 'TIME' | 'APPROVAL' | 'DEPENDENCY' };
export function evaluatePolicyTree<T extends Expression<T>>(node: T, testLeaf: (leaf: T) => boolean): boolean {
  if (node.type === 'GROUP_AND') return node.children.every(child => evaluatePolicyTree(child, testLeaf));
  if (node.type === 'GROUP_OR') return node.children.some(child => evaluatePolicyTree(child, testLeaf));
  return testLeaf(node);
}

export function* walkPolicy<T extends Expression<T>>(node: T): Generator<T> {
  yield node;
  if (node.type === 'GROUP_AND' || node.type === 'GROUP_OR') for (const child of node.children) yield* walkPolicy(child);
}

export function hasEarlyOpeningRisk<T extends Expression<T>>(node: T | null) {
  return !!node && [...walkPolicy(node)].some(part => part.type === 'TIME') &&
    evaluatePolicyTree(node, leaf => leaf.type !== 'TIME');
}

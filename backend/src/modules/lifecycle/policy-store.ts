import { Prisma } from '@prisma/client';
import { ApiError } from '../../common/errors';
import { MAX_POLICY_DEPTH, MAX_POLICY_NODES, type GroupType, type PolicyNode, walkPolicy } from './unlock-policy';

const policyFacts = {
  approvals: { select: { userId: true } },
  dependencyCapsule: { select: { status: true } },
} satisfies Prisma.UnlockConditionInclude;

type FactRow = Prisma.UnlockConditionGetPayload<{ include: typeof policyFacts }>;
export type StoredNode = { id: string } & (
  | { type: GroupType; children: StoredNode[] }
  | { type: 'TIME'; unlockAt: Date }
  | { type: 'APPROVAL'; requiredApprovals: number; electorate: string[]; approvedBy: string[] }
  | { type: 'DEPENDENCY'; dependencyCapsuleId: string; opened: boolean });

export async function readPolicy(tx: Prisma.TransactionClient, capsuleId: string): Promise<StoredNode | null> {
  const rows = await tx.unlockCondition.findMany({
    where: { policy: { capsuleId } }, include: policyFacts,
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: MAX_POLICY_NODES + 1,
  });
  if (rows.length > MAX_POLICY_NODES) return null;
  const children = new Map<string | null, FactRow[]>();
  for (const row of rows) {
    const siblings = children.get(row.parentId) ?? [];
    siblings.push(row);
    children.set(row.parentId, siblings);
  }
  const roots = children.get(null);
  if (roots?.length !== 1) return null;
  function build(node: FactRow, depth: number): StoredNode | null {
    if (depth > MAX_POLICY_DEPTH) return null;
    const { id, nodeType: type } = node;
    const nested = children.get(id) ?? [];
    if (type === 'GROUP_AND' || type === 'GROUP_OR') {
      const descendants = nested.map(child => build(child, depth + 1));
      if (!descendants.length || descendants.some(child => child === null)) return null;
      return { id, type, children: descendants.filter(child => child !== null) };
    }
    if (nested.length) return null;
    switch (type) {
      case 'TIME': return node.unlockAt && { id, type, unlockAt: node.unlockAt };
      case 'APPROVAL':
        return node.requiredApprovals && node.requiredApprovals > 0 ? { id, type, requiredApprovals: node.requiredApprovals,
          electorate: Array.isArray(node.electorateSnapshot)
            ? node.electorateSnapshot.filter(value => typeof value === 'string') : [],
          approvedBy: node.approvals.map(approval => approval.userId) } : null;
      case 'DEPENDENCY':
        return node.dependencyCapsuleId && node.dependencyCapsule
          ? { id, type, dependencyCapsuleId: node.dependencyCapsuleId, opened: node.dependencyCapsule.status === 'UNLOCKED' } : null;
    }
  }
  const tree = build(roots[0], 1);
  return tree && [...walkPolicy(tree)].length === rows.length ? tree : null;
}

type WirePolicy = { type: GroupType; children: WirePolicy[] } | { type: 'TIME'; unlockAt: string }
  | { type: 'APPROVAL'; requiredApprovals: number } | { type: 'DEPENDENCY'; dependencyCapsuleId: string };

export function policyInput(node: StoredNode): WirePolicy {
  switch (node.type) {
    case 'GROUP_AND':
    case 'GROUP_OR': return { type: node.type, children: node.children.map(policyInput) };
    case 'TIME': return { type: node.type, unlockAt: node.unlockAt.toISOString() };
    case 'APPROVAL': return { type: node.type, requiredApprovals: node.requiredApprovals };
    case 'DEPENDENCY': return { type: node.type, dependencyCapsuleId: node.dependencyCapsuleId };
  }
}

export function dependencyIds(root: PolicyNode | StoredNode | null) {
  return root ? [...new Set([...walkPolicy<PolicyNode | StoredNode>(root)]
    .flatMap(node => node.type === 'DEPENDENCY' ? [node.dependencyCapsuleId] : []))] : [];
}

// All transactions that add or remove graph edges take this lock before modifying the graph.
export async function lockPolicyGraph(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(1815282942)::text AS lock`;
}

export async function introducesCycle(tx: Prisma.TransactionClient, capsuleId: string, ids: string[]) {
  if (!ids.length) return false;
  if (ids.includes(capsuleId)) return true;
  const [row] = await tx.$queryRaw<{ cyclic: boolean }[]>`
    WITH RECURSIVE reachable(capsule_id) AS (
      SELECT unnest(ARRAY[${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))}]::uuid[])
      UNION
      SELECT condition.dependency_capsule_id
      FROM reachable
      JOIN unlock_policies AS policy ON policy.capsule_id = reachable.capsule_id
      JOIN unlock_conditions AS condition ON condition.policy_id = policy.id
      WHERE condition.node_type = 'DEPENDENCY' AND condition.dependency_capsule_id IS NOT NULL
        AND reachable.capsule_id <> ${capsuleId}::uuid
    )
    SELECT EXISTS (SELECT 1 FROM reachable WHERE capsule_id = ${capsuleId}::uuid) AS cyclic`;
  return row.cyclic;
}

export const cycleDetected = () => new ApiError('CYCLE_DETECTED', 'This dependency would create a cycle between capsules.', 409);

export async function writePolicy(tx: Prisma.TransactionClient, capsuleId: string, root: PolicyNode | null) {
  if (!root) {
    await tx.unlockPolicy.deleteMany({ where: { capsuleId } });
    return;
  }
  const policy = await tx.unlockPolicy.upsert({
    where: { capsuleId }, create: { capsuleId }, update: { version: { increment: 1 } }, select: { id: true },
  });
  await tx.unlockCondition.deleteMany({ where: { policyId: policy.id } });
  async function insert(node: PolicyNode, parentId: string | null, sortOrder: number) {
    const { id } = await tx.unlockCondition.create({
      data: {
        policyId: policy.id, parentId, sortOrder, nodeType: node.type,
        unlockAt: node.type === 'TIME' ? node.unlockAt : undefined,
        requiredApprovals: node.type === 'APPROVAL' ? node.requiredApprovals : undefined,
        electorateRule: node.type === 'APPROVAL' ? 'SEAL_TIME_EDITORS' : undefined,
        dependencyCapsuleId: node.type === 'DEPENDENCY' ? node.dependencyCapsuleId : undefined,
      },
      select: { id: true },
    });
    if (node.type === 'GROUP_AND' || node.type === 'GROUP_OR')
      for (const [order, child] of node.children.entries()) await insert(child, id, order);
  }
  await insert(root, null, 0);
}

import { createHash } from 'node:crypto';
export interface FiniteBinaryPolicyDagRequest {
  readonly inputBitCount: number;
  readonly entries: ReadonlyArray<{ readonly record: string; readonly action: string }>;
  readonly maximumNodes: number;
  readonly maximumWork: number;
}
export type FiniteBinaryPolicyDagNode =
  | { readonly id: number; readonly kind: 'terminal'; readonly action: string | null }
  | {
      readonly id: number;
      readonly kind: 'branch';
      readonly bitIndex: number;
      readonly zero: number;
      readonly one: number;
    };
/** Exact fixed-order reduced binary decision DAG for a sparse finite
 * policy. Unknown records always return null, never a fabricated action. */
export function compileFiniteBinaryPolicyDag(input: FiniteBinaryPolicyDagRequest) {
  const r = structuredClone(input),
    scope = 'finite-fixed-bit-order-reduced-sparse-policy-decision-DAG' as const,
    bits = r.inputBitCount,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(bits, 1, 1024) ||
    !safe(r.entries.length, 0, 100000) ||
    !safe(r.maximumNodes, 1, 100000) ||
    !safe(r.maximumWork, 1, 100000000) ||
    new Set(r.entries.map((x) => x.record)).size !== r.entries.length ||
    r.entries.some(
      (x) =>
        typeof x.record !== 'string' ||
        x.record.length !== bits ||
        !/^[01]+$/.test(x.record) ||
        typeof x.action !== 'string' ||
        !x.action.length ||
        x.action.length > 4096,
    )
  )
    throw new RangeError('Invalid finite binary policy manifest or work bounds');
  const sortLevels = Math.ceil(Math.log2(r.entries.length + 1)),
    maxActionLength = r.entries.reduce((m, x) => Math.max(m, x.action.length), 0),
    work =
      BigInt(r.entries.length) *
        BigInt(bits * (2 * sortLevels + 8) + maxActionLength * (sortLevels + 2) + 20) +
      BigInt(Math.min(r.maximumNodes, 1 + r.entries.length * (bits + 1))) * 4n;
  if (work > BigInt(r.maximumWork))
    return { status: 'finite-binary-policy-work-withheld' as const, scope, certificate: null };
  const actions = [...new Set(r.entries.map((x) => x.action))].sort(),
    nodes: FiniteBinaryPolicyDagNode[] = [{ id: 0, kind: 'terminal', action: null }],
    actionIds = new Map<string, number>();
  if (actions.length + 1 > r.maximumNodes)
    return { status: 'finite-binary-policy-node-work-withheld' as const, scope, certificate: null };
  for (const action of actions) {
    actionIds.set(action, nodes.length);
    nodes.push({ id: nodes.length, kind: 'terminal', action });
  }
  const unique = new Map<string, number>();
  let unsharedBranchCount = 0;
  // Sorted record ranges avoid materializing two filtered arrays at
  // every prefix. Binary search finds the first 1 within each shared prefix.
  const sorted = [...r.entries].sort((x, y) =>
    x.record < y.record ? -1 : x.record > y.record ? 1 : 0,
  );
  const build = (depth: number, start: number, end: number): number => {
    if (start === end) return 0;
    if (depth === bits) {
      if (end - start !== 1) throw new Error('Original binary policy duplicate leaf');
      return actionIds.get(sorted[start]!.action)!;
    }
    unsharedBranchCount++;
    let lo = start,
      hi = end;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (sorted[mid]!.record[depth] === '0') lo = mid + 1;
      else hi = mid;
    }
    const zero = build(depth + 1, start, lo),
      one = build(depth + 1, lo, end);
    if (zero === one) return zero;
    const key = depth + ':' + zero + ':' + one,
      old = unique.get(key);
    if (old !== undefined) return old;
    if (nodes.length >= r.maximumNodes) throw new Error('finite-binary-policy-node-work-withheld');
    const id = nodes.length;
    nodes.push({ id, kind: 'branch', bitIndex: depth, zero, one });
    unique.set(key, id);
    return id;
  };
  let root: number;
  try {
    root = build(0, 0, sorted.length);
  } catch (error) {
    if (error instanceof Error && error.message === 'finite-binary-policy-node-work-withheld')
      return {
        status: 'finite-binary-policy-node-work-withheld' as const,
        scope,
        certificate: null,
      };
    throw error;
  }
  const depths = Array<number>(nodes.length).fill(0);
  for (const node of nodes)
    if (node.kind === 'branch')
      depths[node.id] = 1 + Math.max(depths[node.zero]!, depths[node.one]!);
  const counts = new Map<string, number>();
  for (const row of r.entries) counts.set(row.action, (counts.get(row.action) ?? 0) + 1);
  const actionCounts = actions.map((action) => ({ action, records: String(counts.get(action)!) })),
    certificate = {
      root,
      nodes,
      knownRecords: r.entries.length,
      unknownRecords: String((1n << BigInt(bits)) - BigInt(r.entries.length)),
      actionCounts,
      unsharedBranchCount,
      reducedBranchCount: nodes.length - actions.length - 1,
      maximumBitTests: depths[root]!,
      requiredWork: String(work),
      fixedBitOrderReducedEstablished: true as const,
      globalVariableOrderOptimumEstablished: false as const,
    };
  return {
    status: 'compiled-finite-binary-policy-DAG' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}

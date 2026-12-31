import { createHash } from 'node:crypto';
export interface DistributedCnotGate {
  readonly control: number;
  readonly target: number;
}
export interface FiniteDistributedCnotRegionSynthesisRequest {
  readonly qubitCount: number;
  readonly placement: readonly string[];
  readonly gates: readonly DistributedCnotGate[];
  /** Extra cost above unit local gate for crossing QPU homes. */
  readonly remoteGatePenalty: number;
  readonly maximumStates: number;
  readonly maximumTransitions: number;
}
type Edge = { control: number; target: number; cost: number };
type SearchNode = { key: number; cost: number };
const keyOrder = (a: SearchNode, b: SearchNode) => a.cost - b.cost || a.key - b.key;
function heapPush(h: SearchNode[], x: SearchNode) {
  h.push(x);
  let i = h.length - 1;
  while (i) {
    const p = (i - 1) >> 1;
    if (keyOrder(h[p]!, x) <= 0) break;
    h[i] = h[p]!;
    i = p;
  }
  h[i] = x;
}
function heapPop(h: SearchNode[]) {
  const first = h[0]!,
    last = h.pop()!;
  if (h.length) {
    let i = 0;
    while (i * 2 + 1 < h.length) {
      let j = i * 2 + 1;
      if (j + 1 < h.length && keyOrder(h[j + 1]!, h[j]!) < 0) j++;
      if (keyOrder(last, h[j]!) <= 0) break;
      h[i] = h[j]!;
      i = j;
    }
    h[i] = last;
  }
  return first;
}
/** Exact weighted linear reversible synthesis on <=4 touched wires in an
 * original contiguous CNOT-only region. CNOTs across declared QPU homes
 * cost 1 + lambda, local cost 1. Search only up to original region cost. */
export function synthesizeFiniteDistributedCnotRegion(
  input: FiniteDistributedCnotRegionSynthesisRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-four-wire-original-CNOT-region-weighted-declared-placement-synthesis' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.qubitCount, 1, 256) ||
    r.placement.length !== r.qubitCount ||
    r.placement.some((x) => typeof x !== 'string' || !x.trim()) ||
    !safe(r.gates.length, 0, 128) ||
    r.gates.some(
      (x) =>
        !safe(x.control, 0, r.qubitCount - 1) ||
        !safe(x.target, 0, r.qubitCount - 1) ||
        x.control === x.target,
    ) ||
    !safe(r.remoteGatePenalty, 0, 1000) ||
    !safe(r.maximumStates, 1, 65536) ||
    !safe(r.maximumTransitions, 1, 10000000)
  )
    throw new RangeError('Invalid declared distributed CNOT region');
  const support = [...new Set(r.gates.flatMap((x) => [x.control, x.target]))].sort((a, b) => a - b),
    n = support.length;
  if (n > 4)
    return {
      status: 'distributed-CNOT-region-support-withheld' as const,
      scope,
      certificate: null,
    };
  const local = new Map(support.map((x, i) => [x, i])),
    cost = (g: DistributedCnotGate) =>
      1 + (r.placement[g.control] === r.placement[g.target] ? 0 : r.remoteGatePenalty),
    originalCost = r.gates.reduce((s, x) => s + cost(x), 0),
    mask = (1 << n) - 1,
    identity = Array.from({ length: n }, (_, i) => 1 << i).reduce(
      (s, x, i) => s | (x << (n * i)),
      0,
    ),
    apply = (key: number, g: { control: number; target: number }) =>
      key ^ (((key >> (n * g.control)) & mask) << (n * g.target)),
    target = r.gates.reduce(
      (s, x) => apply(s, { control: local.get(x.control)!, target: local.get(x.target)! }),
      identity,
    ),
    edges: Edge[] = support.flatMap((_, i) =>
      support.flatMap((__, j) =>
        i === j
          ? []
          : [{ control: i, target: j, cost: cost({ control: support[i]!, target: support[j]! }) }],
      ),
    );
  const dist = new Map<number, number>([[identity, 0]]),
    previous = new Map<number, { key: number; edge: Edge }>(),
    queue: SearchNode[] = [{ key: identity, cost: 0 }];
  let transitions = 0,
    settled = 0,
    found = false;
  while (queue.length) {
    const v = heapPop(queue);
    if (dist.get(v.key) !== v.cost) continue;
    settled++;
    if (v.key === target) {
      found = true;
      break;
    }
    for (const e of edges) {
      if (++transitions > r.maximumTransitions)
        return {
          status: 'distributed-CNOT-region-transition-work-withheld' as const,
          scope,
          certificate: null,
        };
      const next = apply(v.key, e),
        distance = v.cost + e.cost,
        old = dist.get(next);
      if (distance > originalCost || (old !== undefined && old <= distance)) continue;
      if (old === undefined && dist.size >= r.maximumStates)
        return {
          status: 'distributed-CNOT-region-state-work-withheld' as const,
          scope,
          certificate: null,
        };
      dist.set(next, distance);
      previous.set(next, { key: v.key, edge: e });
      heapPush(queue, { key: next, cost: distance });
    }
  }
  if (!found) throw new Error('Original CNOT region must be reachable at its own cost');
  const replacement: DistributedCnotGate[] = [];
  let at = target;
  while (at !== identity) {
    const p = previous.get(at)!;
    replacement.push({ control: support[p.edge.control]!, target: support[p.edge.target]! });
    at = p.key;
  }
  replacement.reverse();
  const selectedCost = dist.get(target)!,
    certificate = {
      support,
      originalTransformRows: Array.from({ length: n }, (_, i) => (target >> (n * i)) & mask),
      replacement,
      originalCost,
      selectedCost,
      originalRemoteGates: r.gates.filter((x) => r.placement[x.control] !== r.placement[x.target])
        .length,
      replacementRemoteGates: replacement.filter(
        (x) => r.placement[x.control] !== r.placement[x.target],
      ).length,
      visitedTransitions: transitions,
      settledStates: settled,
      reachedStates: dist.size,
      exactFiniteRegionalWeightedOptimumEstablished: true as const,
      globalCircuitOptimumEstablished: false as const,
      physicalCommunicationCostEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'certified-declared-distributed-CNOT-region-synthesis' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}

import { certifyNonpreemptiveSporadicDecoderEdf } from './nonpreemptive-sporadic-edf.js';
import type { SporadicDecoderEdfRequest } from './sporadic-decoder-edf.js';

export interface DecoderSporadicPartitionRequest {
  readonly contexts: ReadonlyArray<
    Omit<SporadicDecoderEdfRequest['contexts'][number], 'serviceTicks'>
  >;
  /** Independent declared service lanes, with explicit per-context timing. */
  readonly services: ReadonlyArray<{
    readonly id: string;
    readonly activeResourceUnits: number;
    readonly compatible: ReadonlyArray<{
      readonly contextId: string;
      readonly serviceTicks: number;
    }>;
  }>;
  readonly proofBudget: Pick<
    SporadicDecoderEdfRequest,
    'maxHorizonTicks' | 'maxCriticalEvents' | 'maxWork'
  >;
  readonly maxSearchNodes: number;
  readonly maxTotalProofWork: number;
}
/** Finite exact enumeration of compatible partitions with conservative
 * nonpreemptive all-sporadic-arrival admission on each independent lane.
 * Optimize only certified candidates, not every physically feasible policy. */
export function optimizeDecoderSporadicPartition(r: DecoderSporadicPartitionRequest) {
  const contextCount = r.contexts.length,
    serviceCount = r.services.length;
  const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !int(contextCount, 1, 12) ||
    !int(serviceCount, 1, 6) ||
    !int(r.maxSearchNodes, 1, 100000) ||
    !int(r.maxTotalProofWork, 1, 100000000) ||
    !int(r.proofBudget.maxHorizonTicks, 1, 10000000) ||
    !int(r.proofBudget.maxCriticalEvents, 1, 1000000) ||
    !int(r.proofBudget.maxWork, 1, 10000000)
  )
    throw new RangeError('Invalid finite decoder partition search budget');
  const ids = new Set<string>(),
    serviceIds = new Set<string>();
  for (const c of r.contexts) {
    if (
      !c.id ||
      ids.has(c.id) ||
      !int(c.minimumInterarrivalTicks, 1, Number.MAX_SAFE_INTEGER) ||
      !int(c.relativeDeadlineTicks, 1, c.minimumInterarrivalTicks)
    )
      throw new RangeError('Invalid declared decoder context');
    ids.add(c.id);
  }
  const maps = r.services.map((s) => {
    if (
      !s.id ||
      serviceIds.has(s.id) ||
      !int(s.activeResourceUnits, 0, 1000000) ||
      s.compatible.length > contextCount
    )
      throw new RangeError('Invalid decoder service lane');
    serviceIds.add(s.id);
    const map = new Map<string, number>();
    for (const c of s.compatible) {
      if (
        !ids.has(c.contextId) ||
        map.has(c.contextId) ||
        !int(c.serviceTicks, 1, Number.MAX_SAFE_INTEGER)
      )
        throw new RangeError('Invalid decoder service compatibility or cost');
      map.set(c.contextId, c.serviceTicks);
    }
    return map;
  });
  const compatible = r.contexts.map((c) => maps.flatMap((m, i) => (m.has(c.id) ? [i] : [])));
  type Proof = ReturnType<typeof certifyNonpreemptiveSporadicDecoderEdf>;
  const caches = r.services.map(() => new Map<number, Proof>());
  let nodes = 0,
    proofCalls = 0,
    reservedProofWork = 0,
    completePartitions = 0,
    certifiedPartitions = 0;
  const control = { exhausted: false };
  const isExhausted = () => control.exhausted;
  type Winner = {
    resources: number;
    activeServices: number;
    allocation: Array<{ serviceId: string; contextIds: string[]; certificate: Proof }>;
  };
  const best: { current: Winner | null } = { current: null };
  const masks = Array<number>(serviceCount).fill(0);
  function leaf() {
    completePartitions++;
    const allocation: Winner['allocation'] = [];
    let resources = 0;
    for (const [i, mask] of masks.entries()) {
      if (mask === 0) continue;
      const selected = r.contexts.filter((_c, j) => (mask & (1 << j)) !== 0);
      let proof = caches[i]!.get(mask);
      if (proof === undefined) {
        if (reservedProofWork + r.proofBudget.maxWork > r.maxTotalProofWork) {
          control.exhausted = true;
          return;
        }
        reservedProofWork += r.proofBudget.maxWork;
        proofCalls++;
        proof = certifyNonpreemptiveSporadicDecoderEdf({
          ...r.proofBudget,
          contexts: selected.map((c) => ({ ...c, serviceTicks: maps[i]!.get(c.id)! })),
        });
        caches[i]!.set(mask, proof);
      }
      if (proof.status !== 'sufficient-nonpreemptive-admission') return;
      resources += r.services[i]!.activeResourceUnits;
      allocation.push({
        serviceId: r.services[i]!.id,
        contextIds: selected.map((c) => c.id),
        certificate: proof,
      });
    }
    certifiedPartitions++;
    const candidate = { resources, activeServices: allocation.length, allocation };
    if (
      best.current === null ||
      resources < best.current.resources ||
      (resources === best.current.resources && allocation.length < best.current.activeServices)
    )
      best.current = candidate;
  }
  function dfs(depth: number) {
    if (isExhausted()) return;
    if (nodes === r.maxSearchNodes) {
      control.exhausted = true;
      return;
    }
    nodes++;
    if (depth === contextCount) {
      leaf();
      return;
    }
    for (const i of compatible[depth]!) {
      masks[i]! |= 1 << depth;
      dfs(depth + 1);
      masks[i]! &= ~(1 << depth);
      if (isExhausted()) return;
    }
  }
  dfs(0);
  const common = {
    nodes,
    proofCalls,
    reservedProofWork,
    completePartitions,
    certifiedPartitions,
    scope:
      'independent-declared-service-lanes-conservative-nonpreemptive-certificates-not-fpga-or-global-feasibility' as const,
  };
  const result = best.current;
  return {
    ...common,
    status: isExhausted()
      ? ('search-budget-exhausted' as const)
      : result === null
        ? ('no-certified-partition' as const)
        : ('minimum-resource-certified-partition' as const),
    optimum: result,
  };
}

import type { GraphBellCutCapacityRequest } from './graph-bell-cut-capacity.js';
import {
  verifyGraphEdgeBellRoutingWitness,
  optimizeGraphEdgeBellRouting,
  type GraphEdgeBellRoutingWitness,
} from './graph-edge-bell-routing.js';

/** Fixed-route elementary Bell-pair freshness and storage certificate for a
 * single common consumption round. It does not model entanglement swapping
 * durations, logical gates, fidelity or classical messages. All reserved
 * elementary pairs coexist just before consumption; unused inventory may
 * be discarded. This is a declared batch policy, not global infeasibility.
 */
export interface FreshBellBatchRequest {
  readonly network: GraphBellCutCapacityRequest;
  readonly route: GraphEdgeBellRoutingWitness;
  readonly consumptionRound: number;
  readonly linkFreshness: ReadonlyArray<{
    readonly maximumAgeRounds: number;
    readonly initialAgeRounds: number;
  }>;
  readonly moduleMemoryQubits: readonly number[];
}
const count = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000;
const isObject = (v: unknown): boolean => v !== null && typeof v === 'object';
const isArray = (v: unknown): boolean => Array.isArray(v);
export function certifyFreshBellBatch(r: FreshBellBatchRequest) {
  const { network, route, consumptionRound: t, linkFreshness, moduleMemoryQubits } = r;
  verifyGraphEdgeBellRoutingWitness(network, route);
  if (
    !count(t) ||
    !isArray(linkFreshness) ||
    linkFreshness.length !== network.links.length ||
    !isArray(moduleMemoryQubits) ||
    moduleMemoryQubits.length !== network.modules.length ||
    !Array.from(moduleMemoryQubits).every(count)
  )
    throw new RangeError('Invalid bounded Bell freshness or memory model');
  const loads = route.linkLoads.map((v) => v.load),
    peak = new Array<number>(network.modules.length).fill(0);
  network.links.forEach((l, i) => {
    peak[l.left]! += loads[i]!;
    peak[l.right]! += loads[i]!;
  });
  const memories = network.modules.map((module, i) => ({
    module,
    peakQubits: peak[i]!,
    availableQubits: moduleMemoryQubits[i]!,
    shortfall: Math.max(0, peak[i]! - moduleMemoryQubits[i]!),
  }));
  type Slot = {
    link: number;
    generationRound: number;
    ordinal: number;
    age: number;
    initial: boolean;
  };
  const slots: Slot[][] = [];
  const links = network.links.map((l, i) => {
    const fresh = linkFreshness[i]!;
    if (!isObject(fresh) || !count(fresh.maximumAgeRounds) || !count(fresh.initialAgeRounds))
      throw new RangeError('Invalid link freshness window');
    const earliest = Math.max(l.startupRounds + 1, t - fresh.maximumAgeRounds),
      rounds = Math.max(0, t - earliest + 1);
    const usableGenerated = rounds * l.pairsPerRound,
      usableInitial = t + fresh.initialAgeRounds <= fresh.maximumAgeRounds ? l.initialPairs : 0;
    const demand = loads[i]!,
      available = usableGenerated + usableInitial;
    const shortfall = Math.max(0, demand - available),
      local: Slot[] = [];
    if (shortfall === 0) {
      const generated = Math.min(demand, usableGenerated);
      // Allocate the latest distinct generation slots first. Every demand
      // consumes at t, so this maximizes freshness without changing capacity.
      for (let k = 0; k < generated; k++) {
        const round = t - Math.floor(k / l.pairsPerRound);
        local.push({
          link: i,
          generationRound: round,
          ordinal: k % l.pairsPerRound,
          age: t - round,
          initial: false,
        });
      }
      for (let k = 0; k < demand - generated; k++)
        local.push({
          link: i,
          generationRound: 0,
          ordinal: k,
          age: t + fresh.initialAgeRounds,
          initial: true,
        });
    }
    slots.push(local);
    return {
      link: i,
      demand,
      usableGenerated,
      usableInitial,
      available,
      shortfall,
      maximumAgeRounds: fresh.maximumAgeRounds,
    };
  });
  const badAge = links.some((l) => l.shortfall > 0),
    badMemory = memories.some((m) => m.shortfall > 0);
  if (badAge || badMemory)
    return {
      status: badAge
        ? ('route-freshness-infeasible' as const)
        : ('route-memory-infeasible' as const),
      consumptionRound: t,
      links,
      memories,
      allocations: null,
      evidenceScope: 'fixed-route-common-consumption-policy' as const,
    };
  const offsets = new Array<number>(network.links.length).fill(0);
  // Assign slots in the same deterministic demand order, advancing each link
  // independently; never reuse a slot across two distinct demands.
  const assigned = route.routes.map((d) => ({
    vertices: d.vertices,
    pairs: d.links.map((i) => {
      const index = offsets[i]!;
      offsets[i] = index + 1;
      const slot = slots[i]![index];
      if (slot === undefined) throw new Error('Missing Bell slot');
      return slot;
    }),
  }));
  if (offsets.some((v, i) => v !== slots[i]!.length))
    throw new Error('Bell freshness slot accounting contradiction');
  const identities = new Set(
    assigned.flatMap((d) => d.pairs.map((p) => p.link + ':' + p.generationRound + ':' + p.ordinal)),
  );
  if (identities.size !== route.elementaryPairs) throw new Error('Duplicate elementary Bell slot');
  return {
    status: 'certified-common-consumption' as const,
    consumptionRound: t,
    links,
    memories,
    allocations: assigned,
    evidenceScope: 'fixed-route-common-consumption-policy' as const,
  };
}

/** Find an edgewise route satisfying freshness slots and common peak storage
 * at the declared consumption round, rather than accepting the unconstrained
 * minimum-generation route. This is still a bounded batch policy, not
 * global graph state or physical swap scheduling feasibility.
 */
export function optimizeFreshBellBatch(
  r: Omit<FreshBellBatchRequest, 'route'> & {
    readonly maxPathsPerDemand: number;
    readonly maxSearchNodes: number;
  },
) {
  const { network, consumptionRound: t, linkFreshness, moduleMemoryQubits } = r;
  if (
    !count(t) ||
    !isArray(linkFreshness) ||
    linkFreshness.length !== network.links.length ||
    !isArray(moduleMemoryQubits) ||
    moduleMemoryQubits.length !== network.modules.length ||
    !Array.from(moduleMemoryQubits).every(count)
  )
    throw new RangeError('Invalid bounded Bell freshness or memory model');
  const linkLoadCaps = network.links.map((l, i) => {
    const f = linkFreshness[i]!;
    if (!isObject(f) || !count(f.maximumAgeRounds) || !count(f.initialAgeRounds))
      throw new RangeError('Invalid link freshness window');
    const freshRounds = Math.max(0, t - Math.max(l.startupRounds + 1, t - f.maximumAgeRounds) + 1);
    return (
      freshRounds * l.pairsPerRound +
      (t + f.initialAgeRounds <= f.maximumAgeRounds ? l.initialPairs : 0)
    );
  });
  const route = optimizeGraphEdgeBellRouting({
    ...network,
    linkLoadCaps,
    modulePeakMemoryCaps: moduleMemoryQubits,
    maxPathsPerDemand: r.maxPathsPerDemand,
    maxSearchNodes: r.maxSearchNodes,
  });
  if (route.incumbent === null) return { status: route.status, route, certificate: null };
  const certificate = certifyFreshBellBatch({ ...r, route: route.incumbent });
  if (certificate.status !== 'certified-common-consumption')
    throw new Error('Fresh-route search returned inadmissible batch');
  return { status: route.status, route, certificate };
}

import { parseBinaryRow, gf2Rank, oddParity } from './binary-linear.js';

/** Eq. (13), Theorem 3 and cleaning-sequence sufficient condition of
 * arXiv:2612.46273v1, specialized to binary CSS stabilizer codes. */
export interface CssCleaningSequenceRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly edges: ReadonlyArray<readonly [number, number]>;
  /** Regions proposed for cleaning logical Paulis away from. */
  readonly cleanableRegions: ReadonlyArray<{
    readonly id: string;
    readonly qubits: readonly number[];
  }>;
  readonly spread: number;
  readonly maxLevel: number;
  readonly maxTransitions: number;
}
interface RegionRank {
  readonly size: number;
  readonly logicalX: number;
  readonly logicalZ: number;
  readonly correctable: boolean;
}
export interface CssCleaningStep {
  readonly cleanAwayFrom: string;
  readonly radius: number;
  readonly neighborhood: readonly number[];
  readonly intersection: readonly number[];
  readonly intersectionRank: RegionRank;
}
interface State {
  readonly intersection: bigint;
  readonly parent?: State;
  readonly step?: { readonly id: string; readonly radius: number; readonly neighborhood: bigint };
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
function popcount(bits: bigint): number {
  let size = 0;
  for (let remaining = bits; remaining !== 0n; remaining &= remaining - 1n) size++;
  return size;
}
function indices(mask: bigint, n: number): number[] {
  return Array.from({ length: n }, (_, i) => i).filter((i) => (mask & (1n << BigInt(i))) !== 0n);
}
function maskOf(values: readonly number[], n: number): bigint {
  if (new Set(values).size !== values.length || values.some((v) => !int(v, 0, n - 1)))
    throw new RangeError('Invalid region qubits');
  return values.reduce((mask, v) => mask | (1n << BigInt(v)), 0n);
}
function siteGraph(n: number, edges: ReadonlyArray<readonly [number, number]>) {
  const adjacency = Array.from({ length: n }, () => 0n);
  for (const [a, b] of edges) {
    if (
      !int(a, 0, n - 1) ||
      !int(b, 0, n - 1) ||
      a === b ||
      (adjacency[a]! & (1n << BigInt(b))) !== 0n
    )
      throw new RangeError('Invalid duplicate graph edge');
    adjacency[a]! |= 1n << BigInt(b);
    adjacency[b]! |= 1n << BigInt(a);
  }
  function neighborhood(mask: bigint, radius: number): bigint {
    let current = mask;
    for (let i = 0; i < Math.min(radius, n - 1); i++) {
      let expanded = current;
      for (const site of indices(current, n)) expanded |= adjacency[site]!;
      if (expanded === current) break;
      current = expanded;
    }
    return current;
  }
  if (neighborhood(1n, n - 1) !== (1n << BigInt(n)) - 1n)
    throw new RangeError('Site graph must be connected');
  return { adjacency, neighborhood };
}
/** Search the shortest sufficient cleaning sequence from supplied regions.
 * The CSS erasure rank test certifies each cleaning region and the final
 * intersection. No hierarchy lower bound or global infeasibility follows
 * from failure to find a sequence in this bounded candidate family. */
export function certifyCssCleaningSequence(request: CssCleaningSequenceRequest) {
  const n = request.qubits;
  if (
    !int(n, 1, 128) ||
    request.xChecks.length > 256 ||
    request.zChecks.length > 256 ||
    !int(request.cleanableRegions.length, 1, 24) ||
    !int(request.spread, 0, n - 1) ||
    !int(request.maxLevel, 1, 8) ||
    !int(request.maxTransitions, 1, 10_000)
  )
    throw new RangeError('Invalid bounded CSS cleaning request');
  const X = request.xChecks.map((r) => parseBinaryRow(r, n, 'X check'));
  const Z = request.zChecks.map((r) => parseBinaryRow(r, n, 'Z check'));
  if (X.some((x) => Z.some((z) => oddParity(x & z))))
    throw new RangeError('Noncommuting CSS checks');
  const rankX = gf2Rank(X),
    rankZ = gf2Rank(Z),
    logicalQubits = n - rankX - rankZ;
  if (logicalQubits <= 0) throw new RangeError('CSS code must encode at least one qubit');
  const full = (1n << BigInt(n)) - 1n;
  const cache = new Map<bigint, RegionRank>();
  function rankRegion(mask: bigint): RegionRank {
    const existing = cache.get(mask);
    if (existing !== undefined) return existing;
    const size = popcount(mask),
      outside = full ^ mask;
    const logicalX =
      size - gf2Rank(Z.map((z) => z & mask)) - rankX + gf2Rank(X.map((x) => x & outside));
    const logicalZ =
      size - gf2Rank(X.map((x) => x & mask)) - rankZ + gf2Rank(Z.map((z) => z & outside));
    if (!int(logicalX, 0, logicalQubits) || !int(logicalZ, 0, logicalQubits))
      throw new Error('CSS erasure rank invariant failed');
    const result = { size, logicalX, logicalZ, correctable: logicalX === 0 && logicalZ === 0 };
    cache.set(mask, result);
    return result;
  }
  const { neighborhood } = siteGraph(n, request.edges);
  const ids = new Set<string>();
  const regions = request.cleanableRegions
    .map((region) => {
      if (!region.id || ids.has(region.id))
        throw new RangeError('Region IDs must be nonempty and unique');
      ids.add(region.id);
      const mask = maskOf(region.qubits, n);
      return { id: region.id, mask, rank: rankRegion(mask) };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const usable = regions.filter((r) => r.rank.correctable);
  const regionRanks = regions.map((r) => ({ id: r.id, ...r.rank }));
  let states: State[] = [{ intersection: full }];
  function witness(final: State): CssCleaningStep[] {
    const steps: CssCleaningStep[] = [];
    let state: State | undefined = final;
    while (state?.step !== undefined) {
      steps.push({
        cleanAwayFrom: state.step.id,
        radius: state.step.radius,
        neighborhood: indices(state.step.neighborhood, n),
        intersection: indices(state.intersection, n),
        intersectionRank: rankRegion(state.intersection),
      });
      state = state.parent;
    }
    return steps.reverse();
  }
  let transitions = 0,
    completedLevels = 0;
  for (let level = 1; level <= request.maxLevel; level++) {
    const radius = 2 ** (level - 1) * request.spread;
    const candidates = usable.map((r) => ({
      id: r.id,
      neighborhood: neighborhood(full ^ r.mask, radius),
    }));
    const next = new Map<bigint, State>();
    for (const state of states)
      for (const candidate of candidates) {
        if (transitions >= request.maxTransitions) {
          return {
            status: 'budget-exhausted' as const,
            level: null,
            steps: [],
            logicalQubits,
            regionRanks,
            transitions,
            completedLevels,
          };
        }
        transitions++;
        const intersection = state.intersection & candidate.neighborhood;
        if (next.has(intersection)) continue;
        const rank = rankRegion(intersection);
        const updated: State = {
          intersection,
          parent: state,
          step: { id: candidate.id, radius, neighborhood: candidate.neighborhood },
        };
        if (rank.correctable) {
          return {
            status: 'certified' as const,
            level,
            steps: witness(updated),
            logicalQubits,
            regionRanks,
            transitions,
            completedLevels: level - 1,
          };
        }
        next.set(intersection, updated);
      }
    completedLevels = level;
    states = [...next.values()];
    if (states.length === 0) break;
  }
  return {
    status: 'no-sequence-in-candidates' as const,
    level: null,
    steps: [],
    logicalQubits,
    regionRanks,
    transitions,
    completedLevels,
  };
}

export interface LocalCircuitSpreadRequest {
  readonly qubits: number;
  readonly edges: ReadonlyArray<readonly [number, number]>;
  /** Temporal order, with pairwise-disjoint gate supports within each layer. */
  readonly layers: ReadonlyArray<ReadonlyArray<readonly number[]>>;
}
/** A graph-metric upper bound on both U O U† and U† O U support spread,
 * by propagating arbitrary single-site support through forward and reverse
 * circuit layers. Does not assume a gate's matrix or certify code preservation.
 */
export function boundLocalCircuitSpread(request: LocalCircuitSpreadRequest) {
  const n = request.qubits;
  if (
    !int(n, 1, 128) ||
    request.layers.length > 512 ||
    request.layers.reduce((sum, layer) => sum + layer.length, 0) > 4096
  )
    throw new RangeError('Invalid bounded circuit spread request');
  const { neighborhood } = siteGraph(n, request.edges);
  const layers = request.layers.map((layer) => {
    let occupied = 0n;
    return layer.map((gate) => {
      if (gate.length === 0) throw new RangeError('Empty gate support');
      const mask = maskOf(gate, n);
      if ((mask & occupied) !== 0n)
        throw new RangeError('Overlapping gate supports in a simultaneous layer');
      occupied |= mask;
      return mask;
    });
  });
  const forward = Array.from({ length: n }, (_, i) => 1n << BigInt(i));
  function propagate(cone: bigint, ordered: ReadonlyArray<readonly bigint[]>) {
    for (const layer of ordered) {
      let next = cone;
      for (const gate of layer) if ((cone & gate) !== 0n) next |= gate;
      cone = next;
    }
    return cone;
  }
  const backwardLayers = [...layers].reverse();
  const perSite = forward.map((single, i) => {
    const f = propagate(single, layers),
      b = propagate(single, backwardLayers);
    const both = f | b;
    let radius = 0,
      reached = single;
    while ((both & ~reached) !== 0n) {
      reached = neighborhood(reached, 1);
      radius++;
    }
    return { site: i, forward: indices(f, n), reverse: indices(b, n), radius };
  });
  return {
    spreadUpper: Math.max(...perSite.map((r) => r.radius)),
    perSite,
    codePreservationVerified: false as const,
  };
}

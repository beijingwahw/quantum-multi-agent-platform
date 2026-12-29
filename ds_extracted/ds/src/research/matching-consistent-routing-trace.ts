import { createHash } from 'node:crypto';
import {
  certifySingleSwapTransition,
  verifySwapBoundaryWitness,
  type SwapEdge,
} from './matching-consistent-swap-routing.js';

/** Compiler trace verifier for complete occupancy. Two-qubit gates and SWAPs
 * may execute concurrently only on disjoint sites. An explicit one-layer
 * layout transition must be a matching. No fused native gate equivalence is
 * assumed; logical gate semantics/order are checked against the fixed input
 * layers, not inferred from layout transitions. */
export interface RoutingTraceGate {
  readonly id: string;
  /** Caller-canonical operation content, not inferred from routing. */
  readonly canonicalGate: string;
  readonly logicalA: string;
  readonly logicalB: string;
}
export interface RoutedTraceGate extends RoutingTraceGate {
  readonly physicalA: string;
  readonly physicalB: string;
}
export interface MappingTraceLayer {
  readonly before: readonly string[];
  readonly after: readonly string[];
  readonly swaps: ReadonlyArray<readonly [string, string]>;
  readonly gates: readonly RoutedTraceGate[];
}
export interface MatchingRoutingTrace {
  readonly contextId: string;
  readonly physicalSites: readonly string[];
  readonly couplingEdges: ReadonlyArray<readonly [string, string]>;
  readonly initialOccupants: readonly string[];
  readonly finalOccupants: readonly string[];
  readonly inputLayers: ReadonlyArray<readonly RoutingTraceGate[]>;
  readonly layers: readonly MappingTraceLayer[];
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const pair = (x: unknown): boolean => Array.isArray(x) && x.length === 2;
const validLabel = (x: unknown): x is string =>
  typeof x === 'string' && x.trim().length > 0 && x.length <= 1024;
export function verifyMatchingRoutingTrace(r: MatchingRoutingTrace) {
  const { physicalSites: sites, initialOccupants: initial, finalOccupants: final } = r;
  if (
    !validLabel(r.contextId) ||
    !isArray(sites) ||
    sites.length < 1 ||
    sites.length > 256 ||
    !Array.from(sites).every(validLabel) ||
    new Set(sites).size !== sites.length ||
    !isArray(initial) ||
    initial.length !== sites.length ||
    !Array.from(initial).every(validLabel) ||
    new Set(initial).size !== sites.length ||
    !isArray(r.layers) ||
    r.layers.length > 100_000 ||
    !isArray(r.inputLayers) ||
    r.inputLayers.length > 100_000 ||
    !isArray(r.couplingEdges) ||
    r.couplingEdges.length > (sites.length * (sites.length - 1)) / 2
  )
    throw new RangeError('Invalid bounded compiler routing trace');
  if (
    (sites.length + r.couplingEdges.length) * r.layers.length > 5_000_000 ||
    sites.length * r.inputLayers.length > 5_000_000
  )
    throw new RangeError('Aggregate routing replay budget exceeded');
  const siteMap = new Map(sites.map((s, i) => [s, i]));
  const logical = new Set(initial);
  const n = sites.length;
  const validOccupants = (x: readonly string[]) =>
    isArray(x) &&
    x.length === n &&
    Array.from(x).every((id) => logical.has(id)) &&
    new Set(x).size === n;
  if (!validOccupants(final)) throw new RangeError('Invalid final mapping');
  const key = (a: number, b: number) => Math.min(a, b) * n + Math.max(a, b);
  const edgeKeys = new Set<number>();
  const edges: SwapEdge[] = r.couplingEdges
    .map((e): SwapEdge => {
      if (!pair(e)) throw new RangeError('Invalid coupling edge');
      const a = siteMap.get(e[0]),
        b = siteMap.get(e[1]);
      if (a === undefined || b === undefined || a === b || edgeKeys.has(key(a, b)))
        throw new RangeError('Invalid or duplicate coupling edge');
      edgeKeys.add(key(a, b));
      return [Math.min(a, b), Math.max(a, b)];
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const inputIds = new Set<string>();
  const inputGroups = r.inputLayers.map((group) => {
    if (!isArray(group) || group.length === 0 || group.length > Math.floor(n / 2))
      throw new RangeError('Invalid input gate layer');
    const used = new Set<string>();
    for (const g of group) {
      const raw: unknown = g;
      if (
        raw === null ||
        typeof raw !== 'object' ||
        !validLabel(g.id) ||
        !validLabel(g.canonicalGate) ||
        inputIds.has(g.id) ||
        !logical.has(g.logicalA) ||
        !logical.has(g.logicalB) ||
        g.logicalA === g.logicalB ||
        used.has(g.logicalA) ||
        used.has(g.logicalB)
      )
        throw new RangeError('Invalid input gate identity or incidence');
      used.add(g.logicalA);
      used.add(g.logicalB);
      inputIds.add(g.id);
    }
    return new Map(group.map((g) => [g.id, g]));
  });
  const same = (a: readonly string[], b: readonly string[]) => a.every((id, i) => id === b[i]);
  let current = initial.slice(),
    gateLayer = 0,
    swaps = 0,
    swapLayers = 0,
    mixedLayers = 0,
    gateCount = 0;
  const seenInput = new Set<string>();
  const layerDigests: string[] = [];
  const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
  const rejected = (layer: number, reason: string) => ({
    valid: false as const,
    reason,
    invalidLayer: layer,
    resourceLedger: null,
    traceDigest: null,
  });
  for (const [i, l] of r.layers.entries()) {
    const raw: unknown = l;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !validOccupants(l.before) ||
      !validOccupants(l.after) ||
      !isArray(l.swaps) ||
      !isArray(l.gates) ||
      l.swaps.length + l.gates.length > Math.floor(n / 2) ||
      l.swaps.length + l.gates.length === 0
    )
      return rejected(i, 'malformed-or-empty-layer');
    if (!same(l.before, current)) return rejected(i, 'stale-boundary-layout');
    const nextSite = new Map(l.after.map((id, index) => [id, index]));
    const destinations = current.map((id) => nextSite.get(id)!);
    const transition = { contextId: r.contextId, sites: n, edges, destinations };
    const expected = certifySingleSwapTransition(transition);
    if (!expected.oneLayerFeasible) return rejected(i, 'nonmatching-layout-transition');
    const occupied = new Set<number>(),
      declared: SwapEdge[] = [];
    for (const e of l.swaps) {
      if (!pair(e)) return rejected(i, 'malformed-swap');
      const a = siteMap.get(e[0]),
        b = siteMap.get(e[1]);
      if (
        a === undefined ||
        b === undefined ||
        a === b ||
        !edgeKeys.has(key(a, b)) ||
        occupied.has(a) ||
        occupied.has(b)
      )
        return rejected(i, 'invalid-swap-matching');
      occupied.add(a);
      occupied.add(b);
      declared.push([a, b]);
    }
    if (!verifySwapBoundaryWitness(transition, declared.length === 0 ? [] : [declared]).valid)
      return rejected(i, 'declared-swaps-do-not-realize-layout');
    if (l.gates.length > 0) {
      const group = inputGroups[gateLayer];
      if (group === undefined) return rejected(i, 'extra-gate-layer');
      for (const g of l.gates) {
        const rawGate: unknown = g;
        if (
          rawGate === null ||
          typeof rawGate !== 'object' ||
          !validLabel(g.id) ||
          !validLabel(g.canonicalGate) ||
          !logical.has(g.logicalA) ||
          !logical.has(g.logicalB) ||
          seenInput.has(g.id)
        )
          return rejected(i, 'duplicate-or-malformed-logical-gate');
        const original = group.get(g.id),
          a = siteMap.get(g.physicalA),
          b = siteMap.get(g.physicalB);
        if (
          original?.canonicalGate !== g.canonicalGate ||
          original.logicalA !== g.logicalA ||
          original.logicalB !== g.logicalB ||
          a === undefined ||
          b === undefined ||
          a === b ||
          current[a] !== g.logicalA ||
          current[b] !== g.logicalB ||
          !edgeKeys.has(key(a, b)) ||
          occupied.has(a) ||
          occupied.has(b)
        )
          return rejected(i, 'gate-semantics-layout-or-resource-conflict');
        occupied.add(a);
        occupied.add(b);
        seenInput.add(g.id);
        gateCount++;
      }
      if ([...group.keys()].every((id) => seenInput.has(id))) gateLayer++;
    }
    if (declared.length > 0) {
      swaps += declared.length;
      swapLayers++;
      if (l.gates.length > 0) mixedLayers++;
    }
    layerDigests.push(
      hash([
        l.before,
        l.after,
        declared,
        l.gates.map((g) => [
          g.id,
          g.canonicalGate,
          g.logicalA,
          g.logicalB,
          g.physicalA,
          g.physicalB,
        ]),
      ]),
    );
    current = l.after.slice();
  }
  if (gateLayer !== inputGroups.length || seenInput.size !== inputIds.size)
    return rejected(r.layers.length, 'missing-input-gate');
  if (!same(current, final)) return rejected(r.layers.length, 'final-layout-mismatch');
  return {
    valid: true as const,
    reason: null,
    invalidLayer: null,
    resourceLedger: {
      depth: r.layers.length,
      swaps,
      swapLayers,
      mixedLayers,
      gateCount,
      inputLayerCount: inputGroups.length,
    },
    traceDigest: hash([
      r.contextId,
      sites,
      edges,
      initial,
      final,
      r.inputLayers.map((group) =>
        group.map((g) => [g.id, g.canonicalGate, g.logicalA, g.logicalB]),
      ),
      layerDigests,
    ]),
    scope: 'no-fusion-complete-occupancy-fixed-input-layers' as const,
  };
}

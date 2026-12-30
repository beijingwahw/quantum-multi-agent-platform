/** Exact bounded variable-path extension of the static two-phase
 * color-code occupancy model (arXiv:2612.45424v1 §III-B/C).
 * Edges are assumed compatible; no physical channel claim. */
import {
  validateColorCodeTwoPhasePlacement,
  type ColorCodeRoutingPath,
  type ColorCodeAuxiliaryPlacement,
} from './color-code-two-phase-routing.js';
export interface ColorCodeVariableRouteRequest {
  readonly edges: ReadonlyArray<readonly [string, string]>;
  readonly demands: ReadonlyArray<{
    readonly id: string;
    readonly control: string;
    readonly target: string;
  }>;
  readonly reservedDataVertices?: readonly string[];
  /** Maximum edges in each simple path. */
  readonly maxHops: number;
  readonly maxPathExpansions: number;
  readonly maxPlacementTrials: number;
}
interface Candidate {
  readonly path: ColorCodeRoutingPath;
  readonly placement: ColorCodeAuxiliaryPlacement;
  readonly phase0: bigint;
  readonly phase1: bigint;
}
export type ColorCodeVariableRouteResult = {
  readonly status: 'feasible' | 'infeasible-within-hop-cap' | 'budget-exhausted';
  readonly paths: readonly ColorCodeRoutingPath[];
  readonly placements: readonly ColorCodeAuxiliaryPlacement[];
  readonly pathExpansions: number;
  readonly placementTrials: number;
  readonly enumerationComplete: boolean;
  readonly candidateCounts: readonly number[];
};
function inspect(r: ColorCodeVariableRouteRequest) {
  if (
    r.edges.length > 2048 ||
    r.demands.length > 12 ||
    !Number.isSafeInteger(r.maxHops) ||
    r.maxHops < 2 ||
    r.maxHops > 16 ||
    !Number.isSafeInteger(r.maxPathExpansions) ||
    r.maxPathExpansions < 0 ||
    r.maxPathExpansions > 100000 ||
    !Number.isSafeInteger(r.maxPlacementTrials) ||
    r.maxPlacementTrials < 0 ||
    r.maxPlacementTrials > 100000
  )
    throw new RangeError('Invalid bounded variable color-code route');
  const id = (x: string) =>
    typeof x === 'string' && x.length > 0 && x.length <= 128 && x.trim() === x;
  const adjacency = new Map<string, Set<string>>();
  for (const [a, b] of r.edges) {
    if (!id(a) || !id(b) || a === b || adjacency.get(a)?.has(b))
      throw new RangeError('Invalid duplicate/self color-code graph edge');
    for (const [u, v] of [
      [a, b],
      [b, a],
    ] as const) {
      const set = adjacency.get(u) ?? new Set<string>();
      set.add(v);
      adjacency.set(u, set);
    }
  }
  if (adjacency.size > 256) throw new RangeError('Color-code graph vertex budget exceeded');
  const endpoints = new Set<string>(),
    ids = new Set<string>(),
    reserved = new Set(r.reservedDataVertices ?? []);
  for (const v of reserved) if (!id(v)) throw new RangeError('Invalid reserved vertex');
  for (const d of r.demands) {
    if (
      !id(d.id) ||
      ids.has(d.id) ||
      !id(d.control) ||
      !id(d.target) ||
      d.control === d.target ||
      !adjacency.has(d.control) ||
      !adjacency.has(d.target) ||
      endpoints.has(d.control) ||
      endpoints.has(d.target)
    )
      throw new RangeError('Invalid demand IDs or shared/missing endpoint');
    ids.add(d.id);
    endpoints.add(d.control);
    endpoints.add(d.target);
  }
  const bits = new Map([...adjacency.keys()].map((v, i) => [v, 1n << BigInt(i)]));
  return { adjacency, endpoints, reserved, bits };
}
export function solveColorCodeVariableTwoPhaseRouting(
  r: ColorCodeVariableRouteRequest,
): ColorCodeVariableRouteResult {
  const { adjacency, endpoints, reserved, bits } = inspect(r);
  let pathExpansions = 0,
    placementTrials = 0;
  const enumeration = { complete: true };
  let candidatesGenerated = 0;
  const domains: Candidate[][] = [];
  function finish(
    status: ColorCodeVariableRouteResult['status'],
    chosen: readonly Candidate[] = [],
  ): ColorCodeVariableRouteResult {
    return {
      status,
      paths: chosen.map((c) => c.path),
      placements: chosen.map((c) => c.placement),
      pathExpansions,
      placementTrials,
      enumerationComplete: enumeration.complete,
      candidateCounts: domains.map((x) => x.length),
    };
  }
  for (const d of r.demands) {
    const domain: Candidate[] = [];
    const local = { truncated: false };
    domains.push(domain);
    // Distance in the allowed induced graph is a safe pruning lower bound.
    const forbidden = (v: string) =>
      v !== d.control && v !== d.target && (endpoints.has(v) || reserved.has(v));
    const distances = new Map<string, number>([[d.target, 0]]),
      queue = [d.target];
    // The iterator sees newly appended BFS vertices.
    for (const u of queue) {
      for (const v of adjacency.get(u) ?? [])
        if (!forbidden(v) && !distances.has(v)) {
          distances.set(v, distances.get(u)! + 1);
          queue.push(v);
        }
    }
    if (!distances.has(d.control)) continue;
    function dfs(vertices: string[], mask: bigint) {
      if (pathExpansions === r.maxPathExpansions) {
        enumeration.complete = false;
        local.truncated = true;
        return;
      }
      pathExpansions++;
      const u = vertices.at(-1)!;
      if (u === d.target) {
        if (vertices.length < 3) return;
        const path = { id: d.id, vertices: [...vertices] };
        for (let a = 1; a < vertices.length - 1; a++) {
          let left = 0n,
            right = 0n;
          for (let i = 0; i < vertices.length; i++) {
            const bit = bits.get(vertices[i]!)!;
            if (i <= a) left |= bit;
            if (i >= a) right |= bit;
          }
          for (const controlPhase of [0, 1] as const) {
            // Candidate memory is capped by the same placement budget;
            // truncation is observable and never an infeasibility proof.
            if (candidatesGenerated >= r.maxPlacementTrials) {
              enumeration.complete = false;
              local.truncated = true;
              return;
            }
            candidatesGenerated++;
            domain.push({
              path,
              placement: { id: d.id, auxiliary: vertices[a]!, controlPhase },
              phase0: controlPhase === 0 ? left : right,
              phase1: controlPhase === 0 ? right : left,
            });
          }
        }
        return;
      }
      const used = vertices.length - 1;
      if (used >= r.maxHops) return;
      for (const v of adjacency.get(u) ?? []) {
        const bit = bits.get(v)!;
        if (
          forbidden(v) ||
          (mask & bit) !== 0n ||
          !distances.has(v) ||
          used + 1 + distances.get(v)! > r.maxHops
        )
          continue;
        dfs([...vertices, v], mask | bit);
        if (local.truncated) return;
      }
    }
    dfs([d.control], bits.get(d.control)!);
  }
  if (domains.some((d) => d.length === 0))
    return finish(enumeration.complete ? 'infeasible-within-hop-cap' : 'budget-exhausted');
  const order = domains
    .map((_, i) => i)
    .sort((a, b) => domains[a]!.length - domains[b]!.length || a - b);
  const chosen: Candidate[] = [];
  function search(depth: number, m0: bigint, m1: bigint): boolean {
    if (depth === order.length) return true;
    for (const c of domains[order[depth]!]!) {
      if (placementTrials === r.maxPlacementTrials) return false;
      placementTrials++;
      if ((c.phase0 & m0) !== 0n || (c.phase1 & m1) !== 0n) continue;
      chosen.push(c);
      if (search(depth + 1, m0 | c.phase0, m1 | c.phase1)) return true;
      chosen.pop();
    }
    return false;
  }
  if (!search(0, 0n, 0n))
    return finish(
      !enumeration.complete || placementTrials === r.maxPlacementTrials
        ? 'budget-exhausted'
        : 'infeasible-within-hop-cap',
    );
  const result = finish('feasible', chosen);
  if (
    !validateColorCodeTwoPhasePlacement(
      { edges: r.edges, paths: result.paths, reservedDataVertices: r.reservedDataVertices ?? [] },
      result.placements,
    ) ||
    result.paths.some((path) => {
      const d = r.demands.find((x) => x.id === path.id);
      return (
        !d ||
        path.vertices[0] !== d.control ||
        path.vertices.at(-1) !== d.target ||
        path.vertices.length - 1 > r.maxHops
      );
    })
  )
    throw new Error('Variable two-phase route failed independent replay');
  return result;
}

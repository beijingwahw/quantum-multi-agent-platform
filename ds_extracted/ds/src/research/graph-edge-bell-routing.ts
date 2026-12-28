import {
  certifyGraphBellCutCapacity,
  type GraphBellCutCapacityRequest,
} from './graph-bell-cut-capacity.js';
import { parseBinaryRow } from './binary-linear.js';

/** Constructive bounded routing of one end-to-end Bell demand per crossing
 * graph edge. Each demand reserves one elementary pair along each simple
 * path edge. This is an ideal edgewise preparation resource protocol,
 * not a universal lower bound or a complete timed swapping/CZ circuit.
 */
export interface GraphEdgeBellRoutingRequest extends GraphBellCutCapacityRequest {
  readonly maxPathsPerDemand: number;
  readonly maxSearchNodes: number;
  /** Optional monotone route constraints for a declared common batch policy. */
  readonly linkLoadCaps?: readonly number[];
  readonly modulePeakMemoryCaps?: readonly number[];
}
export interface GraphEdgeBellRoutingWitness {
  readonly generationRounds: number;
  readonly elementaryPairs: number;
  readonly routes: ReadonlyArray<{
    vertices: readonly [number, number];
    modules: readonly string[];
    links: readonly number[];
  }>;
  readonly linkLoads: ReadonlyArray<{
    link: number;
    load: number;
    initialUsed: number;
    generated: number;
    firstGenerationRound: number | null;
    lastGenerationRound: number | null;
  }>;
}
export function verifyGraphEdgeBellRoutingWitness(
  r: GraphBellCutCapacityRequest,
  w: GraphEdgeBellRoutingWitness,
): void {
  certifyGraphBellCutCapacity(r);
  const n = r.adjacency.length,
    g = r.adjacency.map((a) => parseBinaryRow(a, n, 'adjacency'));
  const expected = new Set<string>();
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      if ((g[a]! & (1n << BigInt(b))) !== 0n && r.placement[a] !== r.placement[b])
        expected.add(a + ':' + b);
  const seen = new Set<string>(),
    loads = new Array<number>(r.links.length).fill(0);
  for (const route of w.routes) {
    const [a, b] = route.vertices,
      key = a + ':' + b;
    if (!expected.has(key) || seen.has(key))
      throw new RangeError('Invalid or duplicate Bell demand witness');
    seen.add(key);
    const nodes = route.modules.map((name) => r.modules.indexOf(name));
    if (
      nodes.length < 2 ||
      new Set(nodes).size !== nodes.length ||
      nodes.some((i) => i < 0) ||
      nodes[0] !== r.placement[a] ||
      nodes[nodes.length - 1] !== r.placement[b] ||
      route.links.length !== nodes.length - 1
    )
      throw new RangeError('Invalid Bell route endpoints or path');
    route.links.forEach((e, i) => {
      const l = r.links[e],
        x = nodes[i]!,
        y = nodes[i + 1]!;
      if (!l || !((l.left === x && l.right === y) || (l.left === y && l.right === x)))
        throw new RangeError('Bell route uses unmatched network link');
      loads[e]!++;
    });
  }
  if (seen.size !== expected.size || w.linkLoads.length !== loads.length)
    throw new RangeError('Incomplete Bell route witness');
  let rounds = 0,
    pairs = 0;
  for (let i = 0; i < loads.length; i++) {
    const l = r.links[i]!,
      claimed = w.linkLoads[i]!,
      load = loads[i]!,
      initialUsed = Math.min(load, l.initialPairs),
      generated = load - initialUsed;
    if (generated > 0 && l.pairsPerRound === 0)
      throw new RangeError('Bell link load exceeds fixed inventory');
    const first = generated === 0 ? null : l.startupRounds + 1,
      last = generated === 0 ? null : l.startupRounds + Math.ceil(generated / l.pairsPerRound);
    if (
      claimed.link !== i ||
      claimed.load !== load ||
      claimed.initialUsed !== initialUsed ||
      claimed.generated !== generated ||
      claimed.firstGenerationRound !== first ||
      claimed.lastGenerationRound !== last
    )
      throw new RangeError('Bell link generation ledger mismatch');
    pairs += load;
    rounds = Math.max(rounds, last ?? 0);
  }
  if (w.generationRounds !== rounds || w.elementaryPairs !== pairs)
    throw new RangeError('Bell route cost mismatch');
}
class PathBudgetExhausted extends Error {}
export function optimizeGraphEdgeBellRouting(r: GraphEdgeBellRoutingRequest) {
  const lower = certifyGraphBellCutCapacity(r),
    m = r.modules.length,
    n = r.adjacency.length;
  if (
    !Number.isSafeInteger(r.maxPathsPerDemand) ||
    r.maxPathsPerDemand < 1 ||
    r.maxPathsPerDemand > 4096 ||
    !Number.isSafeInteger(r.maxSearchNodes) ||
    r.maxSearchNodes < 1 ||
    r.maxSearchNodes > 1_000_000
  )
    throw new RangeError('Invalid bounded Bell route work budget');
  const validCaps = (v: readonly number[] | undefined, count: number) =>
    v === undefined ||
    (Array.isArray(v) &&
      v.length === count &&
      Array.from(v).every((x) => Number.isSafeInteger(x) && x >= 0));
  if (
    !validCaps(r.linkLoadCaps, r.links.length) ||
    !validCaps(r.modulePeakMemoryCaps, r.modules.length)
  )
    throw new RangeError('Invalid declared Bell route caps');
  const base = {
    fundamentalCutLowerBound: lower.minimumRoundLowerBound,
    cutStatus: lower.status,
    evidenceScope: 'ideal-edgewise-elementary-pair-generation' as const,
  };
  const exhausted = (nodes: number, incumbent: GraphEdgeBellRoutingWitness | null) => ({
    ...base,
    status: 'budget-exceeded' as const,
    searchNodes: nodes,
    minimumGenerationRounds: null,
    incumbent,
  });
  const demands: Array<{ vertices: [number, number]; left: number; right: number }> = [];
  const g = r.adjacency.map((a) => parseBinaryRow(a, n, 'adjacency'));
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      if ((g[a]! & (1n << BigInt(b))) !== 0n && r.placement[a] !== r.placement[b]) {
        demands.push({ vertices: [a, b], left: r.placement[a]!, right: r.placement[b]! });
        if (demands.length > 12) return exhausted(0, null);
      }
  if (m > 8) return exhausted(0, null);
  const neighbours = Array.from({ length: m }, () => [] as Array<{ node: number; link: number }>);
  r.links.forEach((l, i) => {
    if (l.initialPairs > 0 || l.pairsPerRound > 0) {
      neighbours[l.left]!.push({ node: l.right, link: i });
      neighbours[l.right]!.push({ node: l.left, link: i });
    }
  });
  type Path = { nodes: number[]; links: number[] };
  function paths(a: number, b: number) {
    const out: Path[] = [];
    function dfs(v: number, nodes: number[], edges: number[]) {
      if (v === b) {
        if (out.length >= r.maxPathsPerDemand) throw new PathBudgetExhausted();
        out.push({ nodes, links: edges });
        return;
      }
      for (const e of neighbours[v]!)
        if (!nodes.includes(e.node)) dfs(e.node, [...nodes, e.node], [...edges, e.link]);
    }
    dfs(a, [a], []);
    return out.sort(
      (a, b) =>
        a.links.length - b.links.length ||
        (a.nodes.join(',') < b.nodes.join(',')
          ? -1
          : a.nodes.join(',') > b.nodes.join(',')
            ? 1
            : 0),
    );
  }
  let menus: Path[][];
  try {
    menus = demands.map((d) => paths(d.left, d.right));
  } catch (e) {
    if (e instanceof PathBudgetExhausted) return exhausted(0, null);
    throw e;
  }
  if (menus.some((p) => p.length === 0))
    return {
      ...base,
      status: 'edgewise-protocol-infeasible' as const,
      searchNodes: 0,
      minimumGenerationRounds: null,
      incumbent: null,
    };
  const order = demands
      .map((_, i) => i)
      .sort((a, b) => menus[a]!.length - menus[b]!.length || a - b),
    loads = Array<number>(r.links.length).fill(0),
    choices = Array<Path | undefined>(demands.length).fill(undefined);
  function linkRounds(i: number): number | null {
    const l = r.links[i]!,
      needed = loads[i]! - l.initialPairs;
    if (needed <= 0) return 0;
    if (l.pairsPerRound === 0) return null;
    return l.startupRounds + Math.ceil(needed / l.pairsPerRound);
  }
  let nodes = 0;
  const search = { finished: true };
  let best: { rounds: number; pairs: number; paths: Path[]; loads: number[] } | null = null;
  function dfs(depth: number) {
    if (++nodes > r.maxSearchNodes) {
      search.finished = false;
      return;
    }
    let rounds = 0,
      pairs = 0;
    const memory = new Array<number>(m).fill(0);
    for (let i = 0; i < loads.length; i++) {
      const load = loads[i]!;
      if (r.linkLoadCaps !== undefined && load > r.linkLoadCaps[i]!) return;
      const link = r.links[i]!;
      memory[link.left]! += load;
      memory[link.right]! += load;
      const t = linkRounds(i);
      if (t === null) return;
      rounds = Math.max(rounds, t);
      pairs += load;
    }
    if (
      r.modulePeakMemoryCaps !== undefined &&
      memory.some((v, i) => v > r.modulePeakMemoryCaps![i]!)
    )
      return;
    if (best !== null && (rounds > best.rounds || (rounds === best.rounds && pairs >= best.pairs)))
      return;
    if (depth === order.length) {
      best = { rounds, pairs, paths: choices.map((p) => p!), loads: [...loads] };
      return;
    }
    const d = order[depth]!;
    for (const p of menus[d]!) {
      choices[d] = p;
      for (const e of p.links) loads[e]!++;
      dfs(depth + 1);
      for (const e of p.links) loads[e]!--;
      choices[d] = undefined;
      if (!search.finished) return;
    }
  }
  dfs(0);
  const result = best as { rounds: number; pairs: number; paths: Path[]; loads: number[] } | null;
  const incumbent: GraphEdgeBellRoutingWitness | null =
    result === null
      ? null
      : {
          generationRounds: result.rounds,
          elementaryPairs: result.pairs,
          routes: demands.map((d, i) => ({
            vertices: d.vertices,
            modules: result.paths[i]!.nodes.map((v) => r.modules[v]!),
            links: result.paths[i]!.links,
          })),
          linkLoads: result.loads.map((load, i) => {
            const l = r.links[i]!,
              initialUsed = Math.min(load, l.initialPairs),
              generated = load - initialUsed;
            return {
              link: i,
              load,
              initialUsed,
              generated,
              firstGenerationRound: generated === 0 ? null : l.startupRounds + 1,
              lastGenerationRound:
                generated === 0 ? null : l.startupRounds + Math.ceil(generated / l.pairsPerRound),
            };
          }),
        };
  if (incumbent !== null) verifyGraphEdgeBellRoutingWitness(r, incumbent);
  if (!search.finished) return exhausted(nodes - 1, incumbent);
  if (result === null)
    return {
      ...base,
      status: 'edgewise-protocol-infeasible' as const,
      searchNodes: nodes,
      minimumGenerationRounds: null,
      incumbent: null,
    };
  if (lower.minimumRoundLowerBound === null || result.rounds < lower.minimumRoundLowerBound)
    throw new Error('Edgewise generation contradicts pure cut bound');
  return {
    ...base,
    status: 'proven-edgewise-optimal' as const,
    searchNodes: nodes,
    minimumGenerationRounds: result.rounds,
    meetsGenerationDeadline: result.rounds <= r.deadlineRounds,
    incumbent,
  };
}

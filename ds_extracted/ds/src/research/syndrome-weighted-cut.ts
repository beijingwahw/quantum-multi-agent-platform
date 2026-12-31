import { createHash } from 'node:crypto';
import { evaluateSyndromeCutCost, type SyndromeCutRequest } from './syndrome-cut-cost.js';

export interface SyndromeWeightedCutRequest extends SyndromeCutRequest {
  readonly cutWeights: ReadonlyArray<{ readonly cutId: string; readonly weight: number }>;
  /** Optional rational fractional matching-dual witness; omitted vertices have zero price. */
  readonly vertexPriceWitness?: {
    readonly denominator: number;
    readonly prices: ReadonlyArray<{ readonly site: string; readonly numerator: number }>;
  };
  /** Exact small-graph matching state budget. Zero disables the search. */
  readonly maxExactMatchingStates: number;
}
type Edge = { a: number; b: number; weight: bigint };
type VertexCover = { prices: bigint[]; denominator: bigint; source: string };
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const serialize = (n: bigint, d: bigint) => ({
  numerator: n.toString(),
  denominator: d.toString(),
});
class MatchingBudgetExceeded extends Error {}

/** Weighted multi-region inequality, arXiv:2609.39705v3 Eq.22 and Lemma S1.
 * All exact-branch cut gate inequalities hold simultaneously. For a layer,
 * each used edge contributes its sum of crossing cut weights, but used
 * edges form a matching. A verified fractional vertex cover upper-bounds
 * the maximum weighted matching (including non-bipartite graphs).
 * An exact small graph matching search can strengthen that upper bound.
 * Never combine approximate per-cut fidelity branch statements as though
 * they referred to the same branch. This is an exact-extraction lower bound.
 */
export function evaluateSyndromeWeightedCutBound(r: SyndromeWeightedCutRequest) {
  const cutReport = evaluateSyndromeCutCost(r);
  if (!int(r.maxExactMatchingStates, 0, 500_000) || r.cutWeights.length !== r.cuts.length)
    throw new RangeError('Invalid weighted cut budget or incomplete weights');
  const weights = new Map<string, bigint>();
  for (const w of r.cutWeights) {
    if (
      !r.cuts.some((c) => c.id === w.cutId) ||
      weights.has(w.cutId) ||
      !int(w.weight, 0, 1_000_000)
    )
      throw new RangeError('Invalid or duplicate weighted cut ID');
    weights.set(w.cutId, BigInt(w.weight));
  }
  if (![...weights.values()].some((w) => w > 0n))
    throw new RangeError('At least one cut weight must be positive');
  const sites = [...r.physicalSites].sort(cmp);
  const index = new Map(sites.map((id, i) => [id, i]));
  const cuts = r.cuts.map((c) => ({ side: new Set(c.side), weight: weights.get(c.id)! }));
  let demand = 0n;
  for (const c of cutReport.cuts) demand += weights.get(c.id)! * BigInt(c.exactCrossGateLower);
  const edges: Edge[] = [];
  for (const e of r.couplers) {
    const weight = cuts.reduce(
      (s, c) => s + (c.side.has(e.a) !== c.side.has(e.b) ? c.weight : 0n),
      0n,
    );
    if (weight > 0n) {
      const a = index.get(e.a)!,
        b = index.get(e.b)!;
      edges.push({ a: Math.min(a, b), b: Math.max(a, b), weight });
    }
  }
  edges.sort((a, b) => a.a - b.a || a.b - b.b);
  const adjacency = sites.map(() => [] as Array<{ site: number; weight: bigint }>);
  const maxima = sites.map(() => 0n);
  for (const e of edges) {
    adjacency[e.a]!.push({ site: e.b, weight: e.weight });
    adjacency[e.b]!.push({ site: e.a, weight: e.weight });
    if (e.weight > maxima[e.a]!) maxima[e.a] = e.weight;
    if (e.weight > maxima[e.b]!) maxima[e.b] = e.weight;
  }
  const sum = (p: readonly bigint[]) => p.reduce((a, b) => a + b, 0n);
  function validateCover(c: VertexCover) {
    if (edges.some((e) => c.prices[e.a]! + c.prices[e.b]! < e.weight * c.denominator))
      throw new RangeError('Weighted matching dual does not cover every edge');
  }
  let best: VertexCover = { prices: maxima, denominator: 2n, source: 'half-maximum-incident-edge' };
  validateCover(best);
  function consider(c: VertexCover) {
    validateCover(c);
    if (sum(c.prices) * best.denominator < sum(best.prices) * c.denominator) best = c;
  }
  // Per-connected-component choice of one color class, when bipartite.
  // Non-bipartite components retain the universal half-incident-max cover.
  const color = new Int8Array(sites.length).fill(-1);
  const bipPrices = [...maxima];
  let hasBipartite = false;
  for (let root = 0; root < sites.length; root++) {
    if (color[root] !== -1 || adjacency[root]!.length === 0) continue;
    color[root] = 0;
    const queue = [root];
    let bipartite = true;
    for (const u of queue)
      for (const e of adjacency[u]!) {
        if (color[e.site] === -1) {
          color[e.site] = 1 - color[u]!;
          queue.push(e.site);
        } else if (color[e.site] === color[u]) bipartite = false;
      }
    if (bipartite) {
      const costs = [0n, 0n];
      for (const u of queue) costs[color[u]!] = costs[color[u]!]! + maxima[u]!;
      const choose = costs[0]! <= costs[1]! ? 0 : 1;
      for (const u of queue) bipPrices[u] = color[u] === choose ? 2n * maxima[u]! : 0n;
      hasBipartite = true;
    }
  }
  if (hasBipartite)
    consider({ prices: bipPrices, denominator: 2n, source: 'component-bipartite-side-cover' });
  if (r.vertexPriceWitness) {
    const w = r.vertexPriceWitness;
    if (!int(w.denominator, 1, 1_000_000_000_000) || w.prices.length > sites.length)
      throw new RangeError('Invalid weighted matching dual denominator or size');
    const prices = sites.map(() => 0n),
      seen = new Set<string>();
    for (const row of w.prices) {
      const i = index.get(row.site);
      if (i === undefined || seen.has(row.site) || !int(row.numerator, 0, 1_000_000_000_000))
        throw new RangeError('Invalid duplicate vertex price');
      seen.add(row.site);
      prices[i] = BigInt(row.numerator);
    }
    consider({
      prices,
      denominator: BigInt(w.denominator),
      source: 'supplied-verified-vertex-price-witness',
    });
  }
  const active = sites.map((_, i) => i).filter((i) => maxima[i]! > 0n);
  let states = 0,
    exactWeight: bigint | null = null,
    exactMatching: Array<[string, string]> | null = null;
  let exactStatus: 'certified' | 'budget-exceeded' | 'disabled-or-too-large' =
    'disabled-or-too-large';
  if (r.maxExactMatchingStates > 0 && active.length <= 24) {
    const dense = new Map(active.map((u, i) => [u, i]));
    const neighbors = active.map((u) =>
      adjacency[u]!.map((e) => ({ v: dense.get(e.site)!, weight: e.weight })),
    );
    const cache = new Map<number, { value: bigint; choice: number }>();
    function solve(mask: number): bigint {
      if (mask === 0) return 0n;
      const known = cache.get(mask);
      if (known) return known.value;
      if (++states > r.maxExactMatchingStates) throw new MatchingBudgetExceeded();
      const u = 31 - Math.clz32(mask & -mask),
        rest = mask ^ (1 << u);
      let value = solve(rest),
        choice = -1;
      for (const e of neighbors[u]!)
        if ((rest & (1 << e.v)) !== 0) {
          const v = e.weight + solve(rest ^ (1 << e.v));
          if (v > value) {
            value = v;
            choice = e.v;
          }
        }
      cache.set(mask, { value, choice });
      return value;
    }
    try {
      let mask = (1 << active.length) - 1;
      exactWeight = solve(mask);
      exactMatching = [];
      while (mask !== 0) {
        const u = 31 - Math.clz32(mask & -mask),
          choice = cache.get(mask)!.choice;
        mask ^= 1 << u;
        if (choice >= 0) {
          exactMatching.push([sites[active[u]!]!, sites[active[choice]!]!]);
          mask ^= 1 << choice;
        }
      }
      if (exactWeight * best.denominator > sum(best.prices))
        throw new Error('Exact matching exceeds verified dual');
      exactStatus = 'certified';
    } catch (e) {
      if (!(e instanceof MatchingBudgetExceeded)) throw e;
      exactStatus = 'budget-exceeded';
    }
  }
  const capacityNumerator = exactWeight ?? sum(best.prices),
    capacityDenominator = exactWeight === null ? best.denominator : 1n;
  const bound =
    demand === 0n
      ? 0n
      : capacityNumerator === 0n
        ? null
        : ceil(demand * capacityDenominator, capacityNumerator);
  // If the result exceeds safe numeric domain it is still a valid BigInt bound.
  const report = {
    modelDigest: cutReport.modelDigest,
    cutRequestDigest: cutReport.requestDigest,
    evidenceDigest: createHash('sha256')
      .update(
        JSON.stringify({
          cutRequestDigest: cutReport.requestDigest,
          weights: [...weights].sort(([a], [b]) => cmp(a, b)).map(([id, w]) => [id, w.toString()]),
          dual: {
            denominator: best.denominator.toString(),
            prices: best.prices.map((x) => x.toString()),
          },
          exactWeight: exactWeight?.toString() ?? null,
        }),
      )
      .digest('hex'),
    weightedRequiredCrossOperations: demand.toString(),
    exactMatchingStatus: exactStatus,
    exactMatchingStates: Math.min(states, r.maxExactMatchingStates),
    exactMaximumWeight: exactWeight?.toString() ?? null,
    exactMaximumMatching: exactMatching,
    dualUpperBound: {
      source: best.source,
      capacity: serialize(sum(best.prices), best.denominator),
      prices: sites
        .map((site, i) => ({ site, numerator: best.prices[i]!.toString() }))
        .filter((p) => p.numerator !== '0'),
    },
    perLayerCapacityUpper: serialize(capacityNumerator, capacityDenominator),
    weightedDepthLower: bound?.toString() ?? null,
    exactTargetRuledOut:
      cutReport.exactTargetRuledOut || bound === null || bound > BigInt(r.targetDepth),
    scope: 'simultaneous-exact-branch-weighted-cut-lower-bound-not-schedule-feasibility' as const,
  };
  return report;
}

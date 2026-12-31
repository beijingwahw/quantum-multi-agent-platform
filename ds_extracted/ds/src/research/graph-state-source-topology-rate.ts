import { gf2Rank, parseBinaryRow } from './binary-linear.js';
import { searchGraphStateBroadcastWitness } from './graph-state-broadcast-fidelity.js';
export interface GraphStateSourceTopologyRequest {
  readonly adjacency: readonly string[];
  readonly charlieVertex: number;
  /** Each independent source connects Charlie and this receiver subset. */
  readonly sourceReceiverSets: ReadonlyArray<readonly number[]>;
  readonly maxMasksPerPureGroup: number;
}
const bit = (i: number) => 1n << BigInt(i);
const int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
/** Theorem 2 arXiv:2612.46843v1: source connectivity partitions receivers.
 * For graph-state targets, total-correlation term is an exact GF(2) sum.
 * Product graph marginals and pure groups with equal cover/cut-rank
 * witness are exact. Other multipartite regularized relative-entanglement
 * terms remain bounded, never silently replaced by entropy.
 */
export function boundGraphStateSourceTopologyRate(r: GraphStateSourceTopologyRequest) {
  const n = r.adjacency.length,
    charlie = r.charlieVertex;
  if (
    !int(n, 2, 128) ||
    !int(charlie, 0, n - 1) ||
    !int(r.sourceReceiverSets.length, 1, 512) ||
    !int(r.maxMasksPerPureGroup, 1, 262144)
  )
    throw new RangeError('Invalid graph-state source topology');
  const g = Array.from(r.adjacency, (row) => parseBinaryRow(row, n, 'graph-state adjacency')),
    all = bit(n) - 1n;
  for (let i = 0; i < n; i++) {
    if (g[i]! & bit(i)) throw new RangeError('Graph topology self loop');
    for (let j = 0; j < i; j++)
      if (Boolean(g[i]! & bit(j)) !== Boolean(g[j]! & bit(i)))
        throw new RangeError('Asymmetric graph topology');
  }
  const parent = Array.from({ length: n }, (_, i) => i),
    covered = new Set<number>();
  function root(i: number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  }
  for (const subset of r.sourceReceiverSets) {
    if (
      !int(subset.length, 1, n - 1) ||
      new Set(subset).size !== subset.length ||
      Array.from(subset).some((i) => !int(i, 0, n - 1) || i === charlie)
    )
      throw new RangeError('Invalid source receiver subset');
    for (const i of subset) {
      covered.add(i);
      parent[root(i)] = root(subset[0]!);
    }
  }
  if (covered.size !== n - 1) throw new RangeError('Source topology does not cover every receiver');
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++)
    if (i !== charlie) {
      const k = root(i),
        list = groups.get(k) ?? [];
      list.push(i);
      groups.set(k, list);
    }
  const entropy = (indices: readonly number[]) => {
    const mask = indices.reduce((s, i) => s | bit(i), 0n);
    return gf2Rank(indices.map((i) => g[i]! & (all ^ mask)));
  };
  const receiverEntropy = entropy([...covered]);
  const reports = [...groups.values()].map((vertices) => {
    const entropyBits = entropy(vertices),
      adj = vertices.map((i) => vertices.map((j) => (g[i]! & bit(j) ? '1' : '0')).join(''));
    const edges: Array<[number, number]> = [];
    for (let i = 0; i < vertices.length; i++)
      for (let j = 0; j < i; j++) if (adj[i]![j] === '1') edges.push([j, i]);
    if (edges.length === 0)
      return {
        vertices,
        entropyBits,
        relativeEntanglementLowerBits: 0,
        relativeEntanglementUpperBits: 0,
        reason: 'edge-free-induced-graph-separable-marginal' as const,
      };
    // Any cover supplies an explicit mixture of at most 2^cover
    // product terms for the induced pure graph. Convexity after the
    // outside vertices are traced gives an upper bound for the marginal.
    const cover = new Set<number>();
    for (const [i, j] of edges) if (!cover.has(i) && !cover.has(j)) cover.add(i);
    let lower = 0,
      upper = cover.size;
    if (entropyBits === 0) {
      if (vertices.length <= 18) {
        const witness = searchGraphStateBroadcastWitness({
          adjacency: adj,
          maxMasks: Math.min(1 << vertices.length, r.maxMasksPerPureGroup),
        });
        lower = witness.cutRank;
        upper = Math.min(upper, witness.coverSize);
      } else {
        // A one-vertex cut of an incident edge certifies at least one ebit.
        lower = 1;
      }
    }
    if (lower > upper) throw new Error('Graph-group relative-entanglement interval invariant');
    return {
      vertices,
      entropyBits,
      relativeEntanglementLowerBits: lower,
      relativeEntanglementUpperBits: upper,
      reason:
        entropyBits === 0
          ? ('pure-group-cut-cover-bracket' as const)
          : ('mixed-group-induced-cover-upper' as const),
    };
  });
  const correlation = reports.reduce((s, x) => s + x.entropyBits, 0) - receiverEntropy;
  if (correlation < 0) throw new Error('Graph-state total correlation invariant');
  let lower = correlation + reports.reduce((s, x) => s + x.relativeEntanglementLowerBits, 0),
    upper = correlation + reports.reduce((s, x) => s + x.relativeEntanglementUpperBits, 0);
  let commonSourceExactWitness: {
    vertexCover: readonly number[];
    cutSide: readonly number[];
  } | null = null;
  // Connected overlapping sources give one receiver component. The common
  // source Theorem 1 + Theorem 3 then evaluates its (possibly mixed) marginal.
  if (groups.size === 1 && n <= 18) {
    const witness = searchGraphStateBroadcastWitness({
      adjacency: r.adjacency,
      maxMasks: Math.min(1 << n, r.maxMasksPerPureGroup),
    });
    if (witness.status === 'equal-witness-found') {
      const exact = witness.coverSize - receiverEntropy;
      if (exact < lower || exact > upper)
        throw new Error('Common-source exact rate outside graph group bracket');
      lower = exact;
      upper = exact;
      commonSourceExactWitness = { vertexCover: witness.vertexCover, cutSide: witness.cutSide };
    }
  }
  return {
    status: lower === upper ? ('exact-rate-certified' as const) : ('rate-interval' as const),
    groups: reports,
    receiverEntropyBits: receiverEntropy,
    totalCorrelationBits: correlation,
    broadcastRateLowerBitsPerCopy: lower,
    broadcastRateUpperBitsPerCopy: upper,
    commonSourceExactWitness,
    scope:
      'ideal-adjustable-independent-ghz-sources-free-receiver-messages-pure-graph-target' as const,
  };
}

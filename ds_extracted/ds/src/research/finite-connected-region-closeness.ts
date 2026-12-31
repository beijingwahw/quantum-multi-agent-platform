import { createHash } from 'node:crypto';
export interface FiniteConnectedRegionGraphRequest {
  readonly vertices: number;
  readonly edges: ReadonlyArray<{ readonly u: number; readonly v: number }>;
  readonly scale: number;
  readonly maxConnectedSubsets: number;
  readonly maxGraphWork: number;
}
export interface FiniteConnectedRegionClosenessRequest extends FiniteConnectedRegionGraphRequest {
  readonly supports: readonly string[];
  readonly maxClosenessWork: number;
}
export const finiteBitWeight = (x: number) => {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
};
export const finiteBitString = (x: number, n: number) =>
  Array.from({ length: n }, (_, i) => ((x & (1 << i)) !== 0 ? '1' : '0')).join('');
export const finiteBitMask = (s: string) =>
  Array.from(s).reduce((m, b, i) => m | (b === '1' ? 1 << i : 0), 0);
/** Complete bounded enumeration of every nonempty connected region with at
 * most ell vertices. The graph is explicitly bound, with no latent geometry. */
export function enumerateFiniteConnectedRegions(input: FiniteConnectedRegionGraphRequest) {
  const r = structuredClone(input),
    n = r.vertices,
    safe = (v: number, a: number, b: number) => Number.isSafeInteger(v) && v >= a && v <= b;
  if (
    !safe(n, 1, 18) ||
    !safe(r.scale, 1, n) ||
    !safe(r.maxConnectedSubsets, 1, 262144) ||
    !safe(r.maxGraphWork, 1, 20_000_000) ||
    r.edges.length > (n * (n - 1)) / 2
  )
    throw new RangeError('Invalid bounded finite connected-region graph');
  const adj = Array<number>(n).fill(0),
    seen = new Set<string>();
  const edges = r.edges
    .map(({ u, v }) => {
      if (!safe(u, 0, n - 1) || !safe(v, 0, n - 1) || u === v)
        throw new RangeError('Invalid graph edge');
      const a = Math.min(u, v),
        b = Math.max(u, v),
        key = `${a},${b}`;
      if (seen.has(key)) throw new RangeError('Duplicate graph edge');
      seen.add(key);
      adj[u] = adj[u]! | (1 << v);
      adj[v] = adj[v]! | (1 << u);
      return { u: a, v: b };
    })
    .sort((a, b) => a.u - b.u || a.v - b.v);
  const connectedMasks: number[] = [];
  let work = 0;
  for (let m = 1; m < 2 ** n; m++) {
    if (work === r.maxGraphWork)
      return { status: 'graph-work-exhausted' as const, certificate: null };
    work++;
    if (finiteBitWeight(m) > r.scale) continue;
    let reached = m & -m,
      frontier = reached;
    while (frontier !== 0) {
      if (work === r.maxGraphWork)
        return { status: 'graph-work-exhausted' as const, certificate: null };
      work++;
      const bit = frontier & -frontier,
        i = 31 - Math.clz32(bit);
      frontier ^= bit;
      const next = adj[i]! & m & ~reached;
      reached |= next;
      frontier |= next;
    }
    if (reached === m) {
      if (connectedMasks.length === r.maxConnectedSubsets)
        return { status: 'connected-region-budget-exhausted' as const, certificate: null };
      connectedMasks.push(m);
    }
  }
  return {
    status: 'complete' as const,
    certificate: {
      graphDigest: createHash('sha256')
        .update(JSON.stringify([n, edges, r.scale]))
        .digest('hex'),
      vertices: n,
      scale: r.scale,
      connectedMasks,
      work,
    },
  };
}
/** Exact closeness = largest support intersection over connected regions of
 * size at most ell, matching the finite graph definition in arXiv:2612.22323. */
export function certifyFiniteConnectedRegionCloseness(
  input: FiniteConnectedRegionClosenessRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-finite-connected-region-support-closeness-not-asymptotic-locality' as const;
  if (
    !Number.isSafeInteger(r.maxClosenessWork) ||
    r.maxClosenessWork < 1 ||
    r.maxClosenessWork > 20_000_000 ||
    r.supports.length < 1 ||
    r.supports.length > 65536 ||
    r.supports.some((s) => typeof s !== 'string' || s.length !== r.vertices || !/^[01]+$/.test(s))
  )
    throw new RangeError('Invalid finite closeness support request');
  const graph = enumerateFiniteConnectedRegions(r);
  if (graph.certificate === null)
    return { status: 'graph-reference-withheld' as const, scope, certificate: null };
  const c = graph.certificate,
    work = c.connectedMasks.length * r.supports.length;
  if (work > r.maxClosenessWork)
    return { status: 'closeness-work-exhausted' as const, scope, certificate: null };
  const supports = r.supports.map((s) => {
    const mask = finiteBitMask(s);
    let closeness = -1,
      witness = 0;
    for (const region of c.connectedMasks) {
      const w = finiteBitWeight(region & mask);
      if (w > closeness) {
        closeness = w;
        witness = region;
      }
    }
    return { support: s, closeness, witnessRegion: finiteBitString(witness, r.vertices) };
  });
  return {
    status: 'certified-exact' as const,
    scope,
    certificate: {
      graphDigest: c.graphDigest,
      scale: r.scale,
      connectedRegions: c.connectedMasks.length,
      graphWork: c.work,
      closenessWork: work,
      supports,
    },
  };
}

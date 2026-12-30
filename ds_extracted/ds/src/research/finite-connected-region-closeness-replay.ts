import { createHash } from 'node:crypto';
import { finiteBitMask, finiteBitWeight } from './finite-connected-region-closeness.js';
import type {
  certifyFiniteConnectedRegionCloseness,
  FiniteConnectedRegionClosenessRequest,
} from './finite-connected-region-closeness.js';
export type FiniteConnectedRegionClosenessReport = ReturnType<
  typeof certifyFiniteConnectedRegionCloseness
>;
/** Independent connected-region growth from all singletons. Every connected
 * subset has a spanning-tree growth order, so exhaustive bounded expansion
 * proves completeness without the producer's all-mask connectivity scan. */
export function verifyFiniteConnectedRegionCloseness(
  input: FiniteConnectedRegionClosenessRequest,
  claimed: FiniteConnectedRegionClosenessReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-finite-connected-region-growth-and-max-intersection-replay' as const;
  const n = r.vertices,
    safe = (v: number, a: number, b: number) => Number.isSafeInteger(v) && v >= a && v <= b;
  if (
    !safe(n, 1, 18) ||
    !safe(r.scale, 1, n) ||
    !safe(maxReplayWork, 1, 20_000_000) ||
    !safe(r.maxConnectedSubsets, 1, 262144) ||
    r.edges.length > (n * (n - 1)) / 2 ||
    r.supports.length < 1 ||
    r.supports.some((s) => typeof s !== 'string' || s.length !== n || !/^[01]+$/.test(s))
  )
    throw new RangeError('Invalid connected region replay request');
  if (p.certificate === null)
    return { status: 'claimed-proof-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const adj = Array<number>(n).fill(0),
    edgeSet = new Set<string>();
  const edges = r.edges
    .map(({ u, v }) => {
      if (!safe(u, 0, n - 1) || !safe(v, 0, n - 1) || u === v)
        throw new RangeError('Invalid graph edge');
      const a = Math.min(u, v),
        b = Math.max(u, v),
        key = String(a) + ',' + String(b);
      if (edgeSet.has(key)) throw new RangeError('Duplicate graph edge');
      edgeSet.add(key);
      adj[u] = adj[u]! | (1 << v);
      adj[v] = adj[v]! | (1 << u);
      return { u: a, v: b };
    })
    .sort((a, b) => a.u - b.u || a.v - b.v);
  const digest = createHash('sha256')
    .update(JSON.stringify([n, edges, r.scale]))
    .digest('hex');
  if (
    c.graphDigest !== digest ||
    c.scale !== r.scale ||
    c.supports.length !== r.supports.length ||
    c.graphWork > r.maxGraphWork
  )
    return mismatch('original graph, scale or support population');
  const regions = Array.from({ length: n }, (_, i) => 1 << i),
    seen = new Set(regions);
  let work = 0;
  if (regions.length > r.maxConnectedSubsets)
    return {
      status: 'connected-region-replay-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  for (const region of regions) {
    if (finiteBitWeight(region) >= r.scale) continue;
    let boundary = 0,
      mask = region;
    while (mask) {
      if (work === maxReplayWork)
        return { status: 'closeness-replay-work-exhausted' as const, scope, certificate: null };
      work++;
      const bit = mask & -mask;
      mask ^= bit;
      boundary |= adj[31 - Math.clz32(bit)]!;
    }
    boundary &= ~region;
    while (boundary) {
      if (work === maxReplayWork)
        return { status: 'closeness-replay-work-exhausted' as const, scope, certificate: null };
      work++;
      const bit = boundary & -boundary;
      boundary ^= bit;
      const next = region | bit;
      if (!seen.has(next)) {
        if (regions.length === r.maxConnectedSubsets)
          return {
            status: 'connected-region-replay-budget-exhausted' as const,
            scope,
            certificate: null,
          };
        seen.add(next);
        regions.push(next);
      }
    }
  }
  if (
    c.connectedRegions !== regions.length ||
    c.closenessWork !== regions.length * r.supports.length ||
    c.closenessWork > r.maxClosenessWork
  )
    return mismatch('false connected region or closeness work count');
  for (const [i, s] of r.supports.entries()) {
    if (work + regions.length > maxReplayWork)
      return { status: 'closeness-replay-work-exhausted' as const, scope, certificate: null };
    work += regions.length;
    const row = c.supports[i]!,
      support = finiteBitMask(s),
      maximum = regions.reduce((z, a) => Math.max(z, finiteBitWeight(a & support)), 0);
    if (
      row.support !== s ||
      row.closeness !== maximum ||
      typeof row.witnessRegion !== 'string' ||
      row.witnessRegion.length !== n ||
      !/^[01]+$/.test(row.witnessRegion)
    )
      return mismatch('incorrect maximal support intersection or witness format');
    const witness = finiteBitMask(row.witnessRegion);
    if (!seen.has(witness) || finiteBitWeight(witness & support) !== maximum)
      return mismatch('invalid connected-region witness');
  }
  return {
    status: 'verified-exact' as const,
    scope,
    certificate: {
      graphDigest: digest,
      connectedRegions: regions.length,
      replayWork: work,
      familyThresholdClaimAllowed: false as const,
    },
  };
}

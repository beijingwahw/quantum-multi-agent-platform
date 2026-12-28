import { createHash } from 'node:crypto';
import { parseBinaryRow, gf2Rank, oddParity } from './binary-linear.js';
export interface SyndromeCutModel {
  readonly dataSites: readonly string[];
  readonly stabilizers: ReadonlyArray<{ readonly x: string; readonly z: string }>;
  readonly physicalSites: readonly string[];
  readonly couplers: ReadonlyArray<{ readonly a: string; readonly b: string }>;
}
export interface SyndromeCutRequest extends SyndromeCutModel {
  readonly cuts: ReadonlyArray<{
    readonly id: string;
    readonly side: readonly string[];
    readonly availableSharedBellPairs: number;
  }>;
  readonly boundaryOperation: 'operator-schmidt-rank-at-most-two' | 'arbitrary-two-qubit';
  readonly targetDepth: number;
  readonly maxMatchingWork: number;
  readonly minimumReferenceFidelity: { readonly numerator: number; readonly denominator: number };
}
const invalidObject = (v: unknown): boolean => typeof v !== 'object' || v === null;
const isArray = (x: unknown): boolean => Array.isArray(x);
const label = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 256;
const int = (x: number, min: number, max: number) =>
  Number.isSafeInteger(x) && x >= min && x <= max;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function unique(v: readonly string[], name: string) {
  if (!isArray(v) || Array.from(v).some((x) => !label(x)) || new Set(v).size !== v.length)
    throw new RangeError('Invalid duplicate or empty ' + name);
  return new Set(v);
}
/** Theorem 9/Lemma 5 and Theorem 13 of arXiv:2609.39705v3.
 * The GF(2) row space must be isotropic; signs are not used for cut cost.
 * Binary rows may be redundant. This measures the ideal nondestructive
 * joint syndrome+postmeasurement state channel, not destructive readout.
 * Matching capacity limits disjoint cross-cut gates per layer. */
export function evaluateSyndromeCutCost(r: SyndromeCutRequest) {
  const n = r.dataSites.length,
    siteSet = unique(r.physicalSites, 'physical site'),
    data = unique(r.dataSites, 'data site');
  if (
    !isArray(r.stabilizers) ||
    !isArray(r.couplers) ||
    !isArray(r.cuts) ||
    Array.from(r.stabilizers).some(invalidObject) ||
    Array.from(r.couplers).some(invalidObject) ||
    Array.from(r.cuts).some(invalidObject) ||
    !int(n, 1, 512) ||
    !int(siteSet.size, n, 1024) ||
    !int(r.stabilizers.length, 0, 1024) ||
    r.couplers.length > 20000 ||
    !int(r.cuts.length, 1, 128) ||
    !int(r.targetDepth, 0, 1_000_000) ||
    !int(r.maxMatchingWork, 1, 5_000_000)
  )
    throw new RangeError('Invalid bounded syndrome cut model');
  if ([...data].some((x) => !siteSet.has(x)))
    throw new RangeError('Missing physical data placement');
  const op: unknown = r.boundaryOperation;
  if (op !== 'operator-schmidt-rank-at-most-two' && op !== 'arbitrary-two-qubit')
    throw new RangeError('Unknown boundary operation class');
  const f = r.minimumReferenceFidelity;
  if (!int(f.denominator, 1, 1_000_000_000_000) || !int(f.numerator, 1, f.denominator))
    throw new RangeError('Invalid positive reference fidelity budget');
  const xs = r.stabilizers.map((row) => parseBinaryRow(row.x, n, 'stabilizer X')),
    zs = r.stabilizers.map((row) => parseBinaryRow(row.z, n, 'stabilizer Z'));
  const masks = xs.map((x, i) => x | (zs[i]! << BigInt(n)));
  for (let i = 0; i < masks.length; i++)
    for (let j = 0; j < i; j++)
      if (oddParity((xs[i]! & zs[j]!) ^ (zs[i]! & xs[j]!)))
        throw new RangeError('Noncommuting stabilizer generators');
  const rank = gf2Rank(masks);
  const sites = [...siteSet].sort(cmp),
    index = new Map(sites.map((id, i) => [id, i])),
    edges: Array<[number, number]> = [],
    seenEdges = new Set<string>();
  for (const e of r.couplers) {
    const a = index.get(e.a),
      b = index.get(e.b);
    if (a === undefined || b === undefined || a === b)
      throw new RangeError('Invalid physical coupler');
    const i = Math.min(a, b),
      j = Math.max(a, b),
      key = JSON.stringify([i, j]);
    if (seenEdges.has(key)) throw new RangeError('Duplicate undirected coupler');
    seenEdges.add(key);
    edges.push([i, j]);
  }
  edges.sort(([a, b], [c, d]) => a - c || b - d);
  // Canonical row-space basis by elimination, then reduction of all pivot columns.
  const pivots = new Map<number, bigint>();
  for (const v of masks) {
    let x = v;
    while (x !== 0n) {
      const i = x.toString(2).length - 1,
        old = pivots.get(i);
      if (old === undefined) {
        pivots.set(i, x);
        break;
      }
      x ^= old;
    }
  }
  const order = [...pivots.keys()].sort((a, b) => a - b);
  for (const i of order)
    for (const j of order)
      if (j > i && (pivots.get(j)! & (1n << BigInt(i))) !== 0n)
        pivots.set(j, pivots.get(j)! ^ pivots.get(i)!);
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        dataSites: [...r.dataSites],
        physicalSites: sites,
        couplers: edges,
        stabilizerRowSpace: order.map((i) => pivots.get(i)!.toString()),
      }),
    )
    .digest('hex');
  const cutIds = new Set<string>(),
    cutKeys = new Set<string>(),
    factor = op === 'operator-schmidt-rank-at-most-two' ? 1 : 2;
  // Maximum allowed deficit d such that 2^-d >= p/q, exactly.
  let allowedMissing = 0;
  while (BigInt(f.numerator) << BigInt(allowedMissing + 1) <= BigInt(f.denominator))
    allowedMissing++;
  let matchingWork = 0;
  function charge() {
    if (++matchingWork > r.maxMatchingWork)
      throw new RangeError('Syndrome cut matching work budget exceeded');
  }
  const reports = r.cuts.map((c) => {
    if (!label(c.id) || cutIds.has(c.id) || !int(c.availableSharedBellPairs, 0, 1_000_000))
      throw new RangeError('Invalid cut id or Bell-pair budget');
    cutIds.add(c.id);
    const side = unique(c.side, 'cut site');
    if (side.size === 0 || side.size === siteSet.size || [...side].some((x) => !siteSet.has(x)))
      throw new RangeError('Invalid physical cut');
    const key = JSON.stringify([...side].sort(cmp)),
      otherKey = JSON.stringify(sites.filter((x) => !side.has(x)));
    const canon = key < otherKey ? key : otherKey;
    if (cutKeys.has(canon)) throw new RangeError('Duplicate complementary cut');
    cutKeys.add(canon);
    let mask = 0n;
    const dataSide: string[] = [];
    for (const [i, s] of r.dataSites.entries())
      if (side.has(s)) {
        mask |= 1n << BigInt(i);
        dataSide.push(s);
      }
    mask |= mask << BigInt(n);
    const rankU = gf2Rank(masks.map((v) => v & mask)),
      rankOther = gf2Rank(masks.map((v) => v & ~mask));
    const chi = rankU + rankOther - rank;
    if (chi < 0 || chi > 2 * Math.min(dataSide.length, n - dataSide.length))
      throw new Error('Invalid stabilizer cut invariant');
    const adj = new Map<number, number[]>();
    for (const [i, j] of edges) {
      const l = side.has(sites[i]!),
        rr = side.has(sites[j]!);
      if (l === rr) continue;
      const a = l ? i : j,
        b = l ? j : i,
        row = adj.get(a) ?? [];
      row.push(b);
      adj.set(a, row);
    }
    // Exact augmenting-path matching; independently certify maximality via
    // Konig minimum vertex cover constructed from the alternating forest.
    const left = [...adj.keys()].sort((a, b) => a - b),
      matchR = new Map<number, number>();
    function augment(a: number, visited: Set<number>): boolean {
      for (const b of adj.get(a) ?? []) {
        charge();
        if (visited.has(b)) continue;
        visited.add(b);
        const old = matchR.get(b);
        if (old === undefined || augment(old, visited)) {
          matchR.set(b, a);
          return true;
        }
      }
      return false;
    }
    for (const a of left) augment(a, new Set<number>());
    const matchL = new Map([...matchR].map(([b, a]) => [a, b]));
    const reachableL = new Set(left.filter((a) => !matchL.has(a))),
      reachableR = new Set<number>(),
      queue = [...reachableL];
    for (const a of queue)
      for (const b of adj.get(a) ?? []) {
        charge();
        if (matchL.get(a) === b || reachableR.has(b)) continue;
        reachableR.add(b);
        const partner = matchR.get(b);
        if (partner !== undefined && !reachableL.has(partner)) {
          reachableL.add(partner);
          queue.push(partner);
        }
      }
    const coverL = new Set(left.filter((a) => !reachableL.has(a)));
    const nu = matchR.size,
      cover = [...coverL, ...reachableR];
    if (
      cover.length !== nu ||
      left.some((a) => (adj.get(a) ?? []).some((b) => !coverL.has(a) && !reachableR.has(b)))
    )
      throw new Error('Cut maximum matching certificate failed');
    const missing = Math.max(0, chi - c.availableSharedBellPairs),
      den = 1n << BigInt(missing);
    const requiredApprox = Math.max(0, chi - allowedMissing),
      capacity = nu * factor;
    const lower = (required: number) =>
      required === 0 ? 0 : capacity === 0 ? null : Math.ceil(required / capacity);
    const depthLower = lower(chi),
      approxDepthLower = lower(requiredApprox);
    return {
      id: c.id,
      physicalSide: [...side].sort(cmp),
      dataSide,
      rankU,
      rankOther,
      chi,
      intrinsicBellPairs: chi,
      boundaryEdges: left.reduce((sum, a) => sum + (adj.get(a)?.length ?? 0), 0),
      matchingSize: nu,
      matching: [...matchR].sort(([a], [b]) => a - b).map(([b, a]) => [sites[a]!, sites[b]!]),
      minimumVertexCover: cover.map((i) => sites[i]!).sort(cmp),
      exactCrossGateLower: Math.ceil(chi / factor),
      exactDepthLower: depthLower,
      approximateDepthLower: approxDepthLower,
      exactDepthRuledOut: depthLower === null || depthLower > r.targetDepth,
      referenceFidelityDepthRuledOut: approxDepthLower === null || approxDepthLower > r.targetDepth,
      sharedBellPairOnly: {
        budget: c.availableSharedBellPairs,
        missing,
        fidelityMaximum: { numerator: '1', denominator: den.toString() },
        halfDiamondMinimum: { numerator: (den - 1n).toString(), denominator: den.toString() },
        exactPossibleInTwoPartyFreeLocalModel: missing === 0,
      },
    };
  });
  return {
    modelDigest,
    requestDigest: createHash('sha256')
      .update(
        JSON.stringify({
          modelDigest,
          operation: op,
          targetDepth: r.targetDepth,
          fidelity: f,
          cuts: reports.map((c) => ({
            id: c.id,
            side: c.physicalSide,
            availableSharedBellPairs: c.sharedBellPairOnly.budget,
          })),
        }),
      )
      .digest('hex'),
    matchingWork,
    stabilizerRank: rank,
    logicalQubits: n - rank,
    boundaryOperation: op,
    targetDepth: r.targetDepth,
    minimumReferenceFidelity: f,
    allowedMissingEntanglementBits: allowedMissing,
    cuts: reports,
    exactTargetRuledOut: reports.some((c) => c.exactDepthRuledOut),
    referenceFidelityTargetRuledOut: reports.some((c) => c.referenceFidelityDepthRuledOut),
    scope:
      'fixed-placement-product-ancilla-syndrome-extraction-cut-lower-bounds-not-schedule-feasibility' as const,
  };
}

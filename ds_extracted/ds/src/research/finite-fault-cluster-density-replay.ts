import { createHash } from 'node:crypto';
import type {
  certifyFiniteFaultClusterDensity,
  FiniteFaultClusterDensityRequest,
} from './finite-fault-cluster-density.js';
export type FiniteFaultClusterDensityReport = ReturnType<typeof certifyFiniteFaultClusterDensity>;
/** Independently verify each supplied block's induced components by disjoint
 * sets, then enumerate compatible families using ordinary vertex sets. */
export function verifyFiniteFaultClusterDensity(
  input: FiniteFaultClusterDensityRequest,
  claimed: FiniteFaultClusterDensityReport,
  maxReplayFamilies: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-explicit-block-fault-density-family-replay' as const;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    n = r.vertices;
  if (
    !safe(n, 1, 18) ||
    r.edges.length > (n * (n - 1)) / 2 ||
    !safe(r.locations.length, 1, 128) ||
    !safe(r.blocks.length, 1, 1024) ||
    !safe(r.minimumLargeComponentSize, 1, n) ||
    !safe(r.requiredDensity.numerator, 0, 1_000_000) ||
    !safe(r.requiredDensity.denominator, 1, 1_000_000) ||
    !safe(r.maxFamilyWork, 1, 2_000_000) ||
    !safe(maxReplayFamilies, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded density replay');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  const seenEdges = new Set<string>();
  const edges = r.edges
    .map(({ u, v }) => {
      if (!safe(u, 0, n - 1) || !safe(v, 0, n - 1) || u === v)
        throw new RangeError('Invalid graph');
      const a = Math.min(u, v),
        b = Math.max(u, v),
        k = `${a},${b}`;
      if (seenEdges.has(k)) throw new RangeError('Duplicate graph edge');
      seenEdges.add(k);
      return { u: a, v: b };
    })
    .sort((a, b) => a.u - b.u || a.v - b.v);
  function parse(s: string) {
    if (typeof s !== 'string' || s.length !== n || !/^[01]+$/.test(s))
      throw new RangeError('Invalid binary support');
    return new Set([...s].flatMap((x, i) => (x === '1' ? [i] : [])));
  }
  function render(v: Set<number>) {
    return Array.from({ length: n }, (_, i) => (v.has(i) ? '1' : '0')).join('');
  }
  function components(active: Set<number>) {
    const parent = Array.from({ length: n }, (_, i) => i);
    function root(j: number) {
      while (parent[j] !== j) j = parent[j]!;
      return j;
    }
    for (const { u, v } of edges) {
      if (active.has(u) && active.has(v)) {
        const a = root(u),
          b = root(v);
        parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
    const groups = new Map<number, Set<number>>();
    for (let i = 0; i < n; i++)
      if (active.has(i)) {
        const j = root(i);
        if (!groups.has(j)) groups.set(j, new Set());
        groups.get(j)!.add(i);
      }
    return [...groups.values()];
  }
  const locations = new Map<string, Set<number>>();
  for (const l of r.locations) {
    const support = parse(l.propagatedSupport);
    if (typeof l.id !== 'string' || !l.id.trim() || locations.has(l.id) || support.size === 0)
      throw new RangeError('Invalid location');
    locations.set(l.id, support);
  }
  const connected = [...locations.values()].every((x) => components(x).length === 1);
  let work = 0,
    violations = 0,
    minN: number | null = null,
    minD = 1;
  type Witness = NonNullable<NonNullable<FiniteFaultClusterDensityReport['certificate']>['worst']>;
  let worst: Witness | null = null,
    firstViolation: Witness | null = null;
  const ids = new Set<string>();
  for (const b of r.blocks) {
    if (
      typeof b.id !== 'string' ||
      !b.id.trim() ||
      ids.has(b.id) ||
      new Set(b.faultLocationIds).size !== b.faultLocationIds.length ||
      b.faultLocationIds.some((x) => !locations.has(x)) ||
      b.residualSupports.length > 8
    )
      throw new RangeError('Invalid block');
    ids.add(b.id);
    const active = parse(b.correctionSupport);
    for (const support of [
      ...b.residualSupports.map(parse),
      ...b.faultLocationIds.map((x) => locations.get(x)!),
    ])
      for (const v of support) active.add(v);
    const large = components(active).filter((x) => x.size >= r.minimumLargeComponentSize);
    for (let fam = 1; fam < 2 ** large.length; fam++) {
      if (work >= maxReplayFamilies || work >= r.maxFamilyWork)
        return { status: 'replay-budget-exhausted' as const, scope, certificate: null };
      work++;
      const members = large.filter((_, i) => Math.floor(fam / 2 ** i) % 2 === 1),
        union = new Set(members.flatMap((x) => [...x])),
        meeting = b.faultLocationIds.filter((x) =>
          [...locations.get(x)!].some((v) => union.has(v)),
        ),
        num = meeting.length,
        den = union.size;
      const w = {
        blockId: b.id,
        family: members.map(render),
        union: render(union),
        faultLocationIds: meeting,
        vertices: den,
        faultLocations: num,
      };
      if (minN === null || num * minD < minN * den) {
        minN = num;
        minD = den;
        worst = w;
      }
      if (num * r.requiredDensity.denominator < r.requiredDensity.numerator * den) {
        violations++;
        firstViolation ??= w;
      }
    }
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b)),
    d = minN === null ? 1 : gcd(minN, minD),
    expected = {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            n,
            edges,
            r.locations,
            r.blocks,
            r.minimumLargeComponentSize,
            r.requiredDensity,
          ]),
        )
        .digest('hex'),
      blocks: r.blocks.length,
      compatibleFamilies: work,
      violations,
      allLocationSupportsConnected: connected,
      minimumDensity:
        minN === null ? null : { numerator: String(minN / d), denominator: String(minD / d) },
      worst,
      firstViolation,
      exhaustiveCircuitBlocksEstablished: false,
      familyThresholdClaimAllowed: false,
    };
  if (
    p.status !== (violations ? 'density-violated' : 'certified-explicit-block-density') ||
    JSON.stringify(p.certificate) !== JSON.stringify(expected)
  )
    return mismatch('transmitted density certificate differs from independent family census');
  return { status: 'verified-explicit-block-density' as const, scope, certificate: expected };
}

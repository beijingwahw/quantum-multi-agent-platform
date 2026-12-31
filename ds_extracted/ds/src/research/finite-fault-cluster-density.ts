import { createHash } from 'node:crypto';
import {
  finiteBitMask,
  finiteBitWeight,
  finiteBitString,
} from './finite-connected-region-closeness.js';
export interface FiniteFaultClusterDensityRequest {
  readonly vertices: number;
  readonly edges: ReadonlyArray<{ readonly u: number; readonly v: number }>;
  readonly locations: ReadonlyArray<{ readonly id: string; readonly propagatedSupport: string }>;
  readonly blocks: ReadonlyArray<{
    readonly id: string;
    readonly faultLocationIds: readonly string[];
    readonly residualSupports: readonly string[];
    readonly correctionSupport: string;
  }>;
  readonly minimumLargeComponentSize: number;
  readonly requiredDensity: { readonly numerator: number; readonly denominator: number };
  readonly maxFamilyWork: number;
}
/** Finite explicit-block analogue of arXiv:2612.22323 Eq. (58).
 * Compute the induced components of the union of propagated fault,
 * residual and correction supports, then enumerate every compatible
 * family of large components. Count DISTINCT fault locations meeting its
 * union, not per-component counts that may double-count a fault. */
export function certifyFiniteFaultClusterDensity(input: FiniteFaultClusterDensityRequest) {
  const r = structuredClone(input),
    scope =
      'finite-explicit-block-fault-location-density-not-exhaustive-circuit-channel-proof' as const,
    n = r.vertices,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (x: string) => typeof x === 'string' && x.length === n && /^[01]+$/.test(x);
  if (
    !safe(n, 1, 18) ||
    r.edges.length > (n * (n - 1)) / 2 ||
    !safe(r.locations.length, 1, 128) ||
    !safe(r.blocks.length, 1, 1024) ||
    !safe(r.minimumLargeComponentSize, 1, n) ||
    !safe(r.requiredDensity.numerator, 0, 1_000_000) ||
    !safe(r.requiredDensity.denominator, 1, 1_000_000) ||
    !safe(r.maxFamilyWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded finite fault cluster density request');
  const adj = Array<number>(n).fill(0),
    edgeIds = new Set<string>();
  const edges = r.edges
    .map(({ u, v }) => {
      if (!safe(u, 0, n - 1) || !safe(v, 0, n - 1) || u === v)
        throw new RangeError('Invalid cluster graph edge');
      const a = Math.min(u, v),
        b = Math.max(u, v),
        key = String(a) + ',' + String(b);
      if (edgeIds.has(key)) throw new RangeError('Duplicate cluster graph edge');
      edgeIds.add(key);
      adj[u] = adj[u]! | (1 << v);
      adj[v] = adj[v]! | (1 << u);
      return { u: a, v: b };
    })
    .sort((a, b) => a.u - b.u || a.v - b.v);
  function components(mask: number) {
    const result: number[] = [];
    let remaining = mask;
    while (remaining) {
      let reached = remaining & -remaining,
        frontier = reached;
      while (frontier) {
        const bit = frontier & -frontier;
        frontier ^= bit;
        const next = adj[31 - Math.clz32(bit)]! & remaining & ~reached;
        reached |= next;
        frontier |= next;
      }
      result.push(reached);
      remaining &= ~reached;
    }
    return result;
  }
  const locations = new Map<string, number>();
  for (const l of r.locations) {
    if (
      typeof l.id !== 'string' ||
      !l.id.trim() ||
      locations.has(l.id) ||
      !valid(l.propagatedSupport) ||
      !l.propagatedSupport.includes('1')
    )
      throw new RangeError('Invalid duplicate fault-location support');
    locations.set(l.id, finiteBitMask(l.propagatedSupport));
  }
  const allLocationSupportsConnected = [...locations.values()].every(
    (s) => components(s).length === 1,
  );
  const ids = new Set<string>();
  let work = 0,
    violations = 0,
    minimumN: number | null = null,
    minimumD = 1;
  type Witness = {
    blockId: string;
    family: readonly string[];
    union: string;
    faultLocationIds: readonly string[];
    vertices: number;
    faultLocations: number;
  };
  let worst: Witness | null = null,
    firstViolation: Witness | null = null;
  for (const block of r.blocks) {
    if (
      typeof block.id !== 'string' ||
      !block.id.trim() ||
      ids.has(block.id) ||
      new Set(block.faultLocationIds).size !== block.faultLocationIds.length ||
      block.faultLocationIds.some((id) => !locations.has(id)) ||
      block.residualSupports.length > 8 ||
      block.residualSupports.some((x) => !valid(x)) ||
      !valid(block.correctionSupport)
    )
      throw new RangeError('Invalid explicit fault cluster block');
    ids.add(block.id);
    const faultSupports = block.faultLocationIds.map((id) => ({ id, mask: locations.get(id)! })),
      union = faultSupports.reduce(
        (s, x) => s | x.mask,
        finiteBitMask(block.correctionSupport) |
          block.residualSupports.reduce((s, x) => s | finiteBitMask(x), 0),
      );
    const large = components(union).filter(
      (x) => finiteBitWeight(x) >= r.minimumLargeComponentSize,
    );
    for (let family = 1; family < 2 ** large.length; family++) {
      if (work === r.maxFamilyWork)
        return { status: 'family-work-budget-exhausted' as const, scope, certificate: null };
      work++;
      const members = large.filter((_, i) => (family & (1 << i)) !== 0),
        W = members.reduce((s, x) => s | x, 0),
        size = finiteBitWeight(W),
        meeting = faultSupports.filter((x) => (x.mask & W) !== 0).map((x) => x.id),
        count = meeting.length;
      const witness = {
        blockId: block.id,
        family: members.map((x) => finiteBitString(x, n)),
        union: finiteBitString(W, n),
        faultLocationIds: meeting,
        vertices: size,
        faultLocations: count,
      };
      if (minimumN === null || count * minimumD < minimumN * size) {
        minimumN = count;
        minimumD = size;
        worst = witness;
      }
      if (count * r.requiredDensity.denominator < r.requiredDensity.numerator * size) {
        violations++;
        firstViolation ??= witness;
      }
    }
  }
  const gcd = (a: number, b: number) => {
      while (b !== 0) {
        const t = a % b;
        a = b;
        b = t;
      }
      return a;
    },
    div = minimumN === null ? 1 : gcd(minimumN, minimumD);
  return {
    status:
      violations === 0
        ? ('certified-explicit-block-density' as const)
        : ('density-violated' as const),
    scope,
    certificate: {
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
      allLocationSupportsConnected,
      minimumDensity:
        minimumN === null
          ? null
          : { numerator: String(minimumN / div), denominator: String(minimumD / div) },
      worst,
      firstViolation,
      exhaustiveCircuitBlocksEstablished: false as const,
      familyThresholdClaimAllowed: false as const,
    },
  };
}

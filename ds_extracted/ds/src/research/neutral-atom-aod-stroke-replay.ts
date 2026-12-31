import { createHash } from 'node:crypto';
import type {
  NeutralAtomAodStrokeRequest,
  verifyNeutralAtomAodStroke,
} from './neutral-atom-aod-stroke.js';
type Evidence = ReturnType<typeof verifyNeutralAtomAodStroke>;
type Vec = readonly [bigint, bigint];
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const identity = (x: string) => typeof x === 'string' && x.trim().length > 0;
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const order = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);
const rational = (n: bigint, d: bigint) => {
  let a = n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  const g = a < 0n ? -a : a;
  return { numerator: String(n / g), denominator: String(d / g) };
};
/** Reconstruct single-stroke evidence using endpoint and stationary
 * quadratic candidates in a distinct planar calculation. */
export function evaluateNeutralAtomAodStrokeIndependently(
  input: NeutralAtomAodStrokeRequest,
): Evidence {
  const r = structuredClone(input),
    n = r.atoms.length;
  if (
    ![r.contextId, r.coordinateUnit, r.tickUnit].every(identity) ||
    n < 1 ||
    n > 4096 ||
    !nonneg(r.minimumSeparation) ||
    r.minimumSeparation === 0 ||
    !nonneg(r.maximumSpeedUnitsPerTick) ||
    !nonneg(r.startTick) ||
    !nonneg(r.endTick) ||
    r.endTick <= r.startTick ||
    (r.requirePickupIntersectionClosure !== undefined &&
      typeof r.requirePickupIntersectionClosure !== 'boolean')
  )
    throw new RangeError('Invalid exact planar replay request');
  const ids = new Set<string>();
  const vector = (p: readonly [number, number]): Vec => {
    if (!Array.isArray(p) || !Object.is(p.length, 2) || !p.every(Number.isSafeInteger))
      throw new RangeError('Invalid planar replay coordinate');
    return [BigInt(p[0]), BigInt(p[1])];
  };
  const atoms = r.atoms.map((a) => {
    if (!identity(a.id) || ids.has(a.id) || typeof a.carriedByAod !== 'boolean')
      throw new RangeError('Invalid planar replay atom');
    ids.add(a.id);
    const from = vector(a.from),
      to = vector(a.to);
    if (!a.carriedByAod && dot(sub(from, to), sub(from, to)) !== 0n)
      throw new RangeError('Stationary atom cannot teleport');
    return { id: a.id, from, to, carried: a.carriedByAod };
  });
  const work = (BigInt(n) * (BigInt(n) + 1n)) / 2n;
  if (work > 20000000n) throw new RangeError('Planar replay work exceeded');
  const duration = BigInt(r.endTick) - BigInt(r.startTick),
    speed2 = (BigInt(r.maximumSpeedUnitsPerTick) * duration) ** 2n,
    sep2 = BigInt(r.minimumSeparation) ** 2n;
  let collisions = 0,
    speedViolations = 0,
    rowViolations = 0,
    columnViolations = 0;
  let closest: {
    ids: [string, string];
    num: bigint;
    den: bigint;
    tNum: bigint;
    tDen: bigint;
  } | null = null;
  for (let i = 0; i < n; i++) {
    const u = atoms[i]!,
      movement = sub(u.to, u.from);
    if (dot(movement, movement) > speed2) speedViolations++;
    for (let j = i + 1; j < n; j++) {
      const v = atoms[j]!,
        left = sub(u.from, v.from),
        right = sub(u.to, v.to),
        change = sub(right, left);
      const candidates = [
        { num: dot(left, left), den: 1n, tNum: 0n, tDen: 1n },
        { num: dot(right, right), den: 1n, tNum: 1n, tDen: 1n },
      ];
      const q = dot(change, change),
        linear = -dot(left, change);
      if (q > 0n && linear > 0n && linear < q) {
        const scaled: [bigint, bigint] = [
          left[0] * q + change[0] * linear,
          left[1] * q + change[1] * linear,
        ];
        candidates.push({ num: dot(scaled, scaled), den: q * q, tNum: linear, tDen: q });
      }
      const best = candidates.reduce((a, b) => (b.num * a.den < a.num * b.den ? b : a));
      if (best.num < sep2 * best.den) collisions++;
      if (!closest || best.num * closest.den < closest.num * best.den)
        closest = { ids: [u.id, v.id], ...best };
      if (u.carried && v.carried) {
        if (order(u.from[0], v.from[0]) !== order(u.to[0], v.to[0])) columnViolations++;
        if (order(u.from[1], v.from[1]) !== order(u.to[1], v.to[1])) rowViolations++;
      }
    }
  }
  const geometryRequest = {
    contextId: r.contextId,
    coordinateUnit: r.coordinateUnit,
    tickUnit: r.tickUnit,
    minimumSeparation: r.minimumSeparation,
    maximumSpeedUnitsPerTick: r.maximumSpeedUnitsPerTick,
    maxWork: 20000000,
    ticks: [r.startTick, r.endTick],
    atoms: r.atoms.map((a) => ({
      id: a.id,
      positions: [
        [a.from[0], a.from[1], 0],
        [a.to[0], a.to[1], 0],
      ],
    })),
  };
  const geometry = {
    contextDigest: hash(geometryRequest),
    collisionIntervals: collisions,
    speedViolations,
    geometryAdmitted: collisions === 0 && speedViolations === 0,
    minimumSquaredSeparation: closest === null ? null : rational(closest.num, closest.den),
    closestApproach:
      closest === null
        ? null
        : {
            atomIds: closest.ids,
            frame: 0,
            tick: rational(
              BigInt(r.startTick) * closest.tDen + closest.tNum * duration,
              closest.tDen,
            ),
          },
    work: String(work),
    scope: 'declared-synchronized-piecewise-linear-3d-geometry' as const,
    coherenceOrTrapDynamicsProved: false as const,
  };
  // Distinct pair enumeration: every occupied crossing of a carried
  // column and carried row must itself be in the declared pickup set.
  let pickupIntersectionViolations = 0;
  for (const stationary of atoms.filter((a) => !a.carried)) {
    if (
      atoms.some((x) => x.carried && x.from[0] === stationary.from[0]) &&
      atoms.some((y) => y.carried && y.from[1] === stationary.from[1])
    )
      pickupIntersectionViolations++;
  }
  const pickupIntersectionClosureEnforced = r.requirePickupIntersectionClosure === true;
  return {
    contextDigest: hash(r),
    carriedAtoms: atoms.filter((a) => a.carried).length,
    rowViolations,
    columnViolations,
    pickupIntersectionViolations,
    pickupIntersectionClosureEnforced,
    geometry,
    admitted:
      geometry.geometryAdmitted &&
      rowViolations === 0 &&
      columnViolations === 0 &&
      (!pickupIntersectionClosureEnforced || pickupIntersectionViolations === 0),
    scope: 'single-declared-planar-aod-stroke-order-and-clearance' as const,
    hardwareFidelityProved: false as const,
  };
}
export function verifyNeutralAtomAodStrokeEvidence(r: NeutralAtomAodStrokeRequest, e: Evidence) {
  try {
    const expected = evaluateNeutralAtomAodStrokeIndependently(r);
    return {
      valid: JSON.stringify(expected) === JSON.stringify(e),
      error:
        JSON.stringify(expected) === JSON.stringify(e)
          ? null
          : 'Independent planar stroke evidence mismatch',
    };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}

import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface QaoaHeldoutObjectivePlan {
  readonly contextId: string;
  readonly objective: {
    readonly denominator: number;
    readonly fields: readonly number[];
    readonly couplings: ReadonlyArray<{
      readonly left: number;
      readonly right: number;
      readonly numerator: number;
    }>;
  };
  readonly baselineId: string;
  readonly proposals: ReadonlyArray<{ readonly id: string; readonly angles: readonly number[] }>;
  readonly frozenTick: number;
  /** Radius relative to exact all-state objective range, frozen before shots. */
  readonly radiusNumerator: number;
  readonly radiusDenominator: number;
  readonly minImprovementNumerator: number;
  readonly minImprovementDenominator: number;
  readonly maximumFailureNumerator: number;
  readonly maximumFailureDenominator: number;
}
export interface QaoaHeldoutShotCohort {
  readonly proposalId: string;
  readonly planDigest: string;
  readonly executionId: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly firstShotTick: number;
  readonly shots: number;
  /** Complete raw coordinate-zero-first bitstring histogram, no filtering. */
  readonly outcomes: ReadonlyArray<{ readonly bits: string; readonly count: number }>;
}
export interface QaoaHeldoutObjectiveRequest {
  readonly plan: QaoaHeldoutObjectivePlan;
  readonly cohorts: readonly QaoaHeldoutShotCohort[];
  readonly assumption: 'independent-fresh-complete-shots-within-each-frozen-proposal';
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function prepare(p: QaoaHeldoutObjectivePlan) {
  const obj = p.objective,
    n = obj.fields.length;
  if (
    typeof p.contextId !== 'string' ||
    !p.contextId.trim() ||
    !int(n, 1, 14) ||
    !int(obj.denominator, 1, 1_000_000_000) ||
    Array.from(obj.fields).some((v) => !int(v, -1_000_000_000, 1_000_000_000)) ||
    obj.couplings.length > 91 ||
    !int(p.proposals.length, 2, 32) ||
    !int(p.frozenTick, 0, Number.MAX_SAFE_INTEGER) ||
    !int(p.radiusDenominator, 1, 1_000_000_000) ||
    !int(p.radiusNumerator, 1, p.radiusDenominator) ||
    !int(p.minImprovementDenominator, 1, 1_000_000_000) ||
    !int(p.minImprovementNumerator, 0, 1_000_000_000) ||
    !int(p.maximumFailureDenominator, 1, 1_000_000_000) ||
    !int(p.maximumFailureNumerator, 1, p.maximumFailureDenominator - 1)
  )
    throw new RangeError('Invalid frozen QAOA objective comparison');
  const ids = new Set<string>(),
    edges = new Set<string>(),
    angleCount = p.proposals[0]!.angles.length;
  if (!int(angleCount, 2, 16) || angleCount % 2 !== 0)
    throw new RangeError('Invalid QAOA angle count');
  for (const x of p.proposals) {
    if (
      typeof x.id !== 'string' ||
      !x.id.trim() ||
      ids.has(x.id) ||
      x.angles.length !== angleCount ||
      !Array.from(x.angles).every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)
    )
      throw new RangeError('Invalid or duplicate QAOA proposal');
    ids.add(x.id);
  }
  if (!ids.has(p.baselineId)) throw new RangeError('Missing frozen QAOA baseline');
  for (const e of obj.couplings) {
    const k = e.left + ':' + e.right;
    if (
      !int(e.left, 0, n - 1) ||
      !int(e.right, e.left + 1, n - 1) ||
      !int(e.numerator, -1_000_000_000, 1_000_000_000) ||
      edges.has(k)
    )
      throw new RangeError('Invalid frozen Ising coupling');
    edges.add(k);
  }
  const field = obj.fields.map(BigInt),
    couplings = obj.couplings.map((e) => ({ ...e, c: BigInt(e.numerator) }));
  const energy = (mask: number) => {
    const z = (i: number) => (mask & (1 << i) ? -1n : 1n);
    return (
      field.reduce((s, v, i) => s + v * z(i), 0n) +
      couplings.reduce((s, e) => s + e.c * z(e.left) * z(e.right), 0n)
    );
  };
  const energies = Array.from({ length: 1 << n }, (_, i) => energy(i));
  const low = energies.reduce((a, b) => (a < b ? a : b)),
    high = energies.reduce((a, b) => (a > b ? a : b));
  // Hash fixed inputs, including the exact proposal angles and evidence rule.
  return { digest: hash(p), energies, low, high, n, den: BigInt(obj.denominator) };
}
export function freezeQaoaHeldoutObjective(p: QaoaHeldoutObjectivePlan) {
  const x = prepare(p);
  return {
    planDigest: x.digest,
    stateCount: x.energies.length,
    minimumEnergy: { numerator: x.low.toString(), denominator: x.den.toString() },
    maximumEnergy: { numerator: x.high.toString(), denominator: x.den.toString() },
  };
}
/** Finite-shot downstream decision gate motivated by arXiv:2612.45824v1:
 * lower geometric error is not a measured energy improvement. Under a
 * declared IID complete-shot model, bounded variance <= range^2/4 and
 * Chebyshev provide exact simultaneous rational objective intervals.
 * No post-selection, repair, adaptive proposal selection or QPU call.
 */
export function auditQaoaHeldoutObjective(r: QaoaHeldoutObjectiveRequest) {
  const assumption: unknown = r.assumption;
  if (assumption !== 'independent-fresh-complete-shots-within-each-frozen-proposal')
    throw new RangeError('Explicit frozen fresh-shot assumption required');
  const p = r.plan,
    x = prepare(p),
    Q = boundedComplexRational(1024),
    zero = Q.f(0n),
    one = Q.f(1n),
    range = x.high - x.low,
    rad = Q.f(BigInt(p.radiusNumerator), BigInt(p.radiusDenominator));
  const compare = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
  const limit = Q.f(BigInt(p.maximumFailureNumerator), BigInt(p.maximumFailureDenominator)),
    gap = Q.f(BigInt(p.minImprovementNumerator), BigInt(p.minImprovementDenominator));
  const source = new Map<string, QaoaHeldoutShotCohort>(),
    execution = new Set<string>();
  if (r.cohorts.length !== p.proposals.length)
    throw new RangeError('Missing or excess frozen shot cohorts');
  const origin = r.cohorts[0]?.evidenceOrigin;
  for (const c of r.cohorts) {
    if (
      c.planDigest !== x.digest ||
      !c.executionId ||
      execution.has(c.executionId) ||
      source.has(c.proposalId) ||
      !p.proposals.some((a) => a.id === c.proposalId) ||
      !int(c.firstShotTick, p.frozenTick + 1, Number.MAX_SAFE_INTEGER) ||
      !int(c.shots, 1, 1_000_000_000) ||
      !int(c.outcomes.length, 1, x.energies.length) ||
      !['measured', 'simulated', 'synthetic'].includes(c.evidenceOrigin) ||
      c.evidenceOrigin !== origin
    )
      throw new RangeError('Invalid, reused, or mismatched held-out cohort');
    source.set(c.proposalId, c);
    execution.add(c.executionId);
  }
  const min = Q.f(x.low, x.den),
    max = Q.f(x.high, x.den),
    radius = Q.mul(Q.f(range, x.den), rad);
  let totalFailure = zero;
  const rows = p.proposals.map((proposal) => {
    const c = source.get(proposal.id)!,
      seen = new Set<string>();
    let total = 0n,
      weighted = 0n;
    for (const o of c.outcomes) {
      if (
        typeof o.bits !== 'string' ||
        o.bits.length !== x.n ||
        /[^01]/.test(o.bits) ||
        seen.has(o.bits) ||
        !int(o.count, 1, c.shots)
      )
        throw new RangeError('Invalid complete QAOA histogram');
      seen.add(o.bits);
      let mask = 0;
      for (let i = 0; i < x.n; i++) if (o.bits[i] === '1') mask |= 1 << i;
      total += BigInt(o.count);
      weighted += BigInt(o.count) * x.energies[mask]!;
    }
    if (total !== BigInt(c.shots)) throw new RangeError('QAOA histogram population mismatch');
    const mean = Q.f(weighted, total * x.den),
      lower = Q.sub(mean, radius),
      upper = Q.add(mean, radius);
    const unbounded = range === 0n ? zero : Q.f(rad.d * rad.d, 4n * total * rad.n * rad.n),
      failure = compare(unbounded, one) > 0n ? one : unbounded;
    totalFailure = Q.add(totalFailure, failure);
    return {
      id: proposal.id,
      mean,
      lower: compare(lower, min) < 0n ? min : lower,
      upper: compare(upper, max) > 0n ? max : upper,
      failure,
      shots: c.shots,
    };
  });
  const baseline = rows.find((a) => a.id === p.baselineId)!;
  const confident = compare(totalFailure, limit) <= 0n;
  const rowsOut = rows.map((a) => {
    const certifiedGap = Q.sub(baseline.lower, a.upper);
    return {
      proposalId: a.id,
      shots: a.shots,
      mean: serializeSignedRational(a.mean),
      lower: serializeSignedRational(a.lower),
      upper: serializeSignedRational(a.upper),
      failureUpper: serializeSignedRational(a.failure),
      certifiedImprovementLower: serializeSignedRational(certifiedGap),
      improvementCertified: confident && a.id !== p.baselineId && compare(certifiedGap, gap) > 0n,
    };
  });
  return {
    planDigest: x.digest,
    evidenceOrigin: origin,
    confidenceQualified: confident,
    jointFailureUpper: serializeSignedRational(
      compare(totalFailure, one) > 0n ? one : totalFailure,
    ),
    rows: rowsOut,
    scope: 'conditional-complete-iid-heldout-objective-comparison-not-quantum-advantage' as const,
  };
}

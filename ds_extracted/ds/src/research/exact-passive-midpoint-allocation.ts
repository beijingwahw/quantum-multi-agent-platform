import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyPassiveMidpointPiecewiseError } from './exact-passive-midpoint-error.js';
import type { ExactPassiveMidpointLedgerRequest } from './exact-passive-midpoint-ledger.js';

export interface PassiveMidpointAllocationRequest extends ExactPassiveMidpointLedgerRequest {
  /** Each original interval is piecewise constant; subdivisions are equal within that interval. */
  readonly maxSubsteps: number;
  readonly toleranceNumerator: number;
  readonly toleranceDenominator: number;
}

/** Find minimum integer substep count meeting a conservative uncapped
 * additive cubic error bound within the declared finite class.
 * Marginal decreases c/n²-c/(n+1)² are nonincreasing, so greedy allocation
 * is exact for this separable integer objective. */
export function allocateCertifiedPassiveMidpointSteps(r: PassiveMidpointAllocationRequest) {
  const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !int(r.maxSubsteps, 1, 64) ||
    r.steps.length > r.maxSubsteps ||
    !int(r.toleranceNumerator, 0, 1000000) ||
    !int(r.toleranceDenominator, 1, 1000000) ||
    r.toleranceNumerator >= 2 * r.toleranceDenominator
  )
    throw new RangeError('Invalid bounded passive midpoint allocation budget or tolerance');
  const base = certifyPassiveMidpointPiecewiseError(r);
  const scope =
    'minimal-equal-subdivision-count-for-uncapped-rational-error-bound-not-global-integrator-optimum' as const;
  if (base.certificate === null)
    return { status: 'work-budget-exhausted' as const, scope, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits);
  const coefficients = base.certificate.perStep.map((step, i) => {
    const b = a.f(
      BigInt(step.generatorNormUpper.numerator),
      BigInt(step.generatorNormUpper.denominator),
    );
    const duration = r.steps[i]!;
    const x = a.scale(b, BigInt(duration.stepNumerator), BigInt(duration.stepDenominator));
    return a.scale(a.mul(a.mul(x, x), x), 5n, 12n);
  });
  const counts = Array<number>(r.steps.length).fill(1);
  const total = (c: readonly number[]) =>
    coefficients.reduce((sum, v, i) => a.add(sum, a.scale(v, 1n, BigInt(c[i]!) ** 2n)), a.f(0n));
  const tol = a.f(BigInt(r.toleranceNumerator), BigInt(r.toleranceDenominator));
  let used = counts.length,
    bound = total(counts),
    requiredWork = base.requiredWork;
  const canSplit = (i: number, n: number) => r.steps[i]!.stepDenominator * n <= 1000000;
  // The validation limit on rational step denominators is a hard capacity for each interval.
  while (a.sub(bound, tol).n > 0n && used < r.maxSubsteps) {
    if (requiredWork + r.steps.length > r.maxWork)
      return { status: 'work-budget-exhausted' as const, scope, certificate: null };
    requiredWork += r.steps.length;
    let best = -1,
      gain: SignedRational = a.f(0n);
    for (const [i, c] of coefficients.entries()) {
      const n = counts[i]!;
      if (!canSplit(i, n + 1)) continue;
      const next = a.sub(a.scale(c, 1n, BigInt(n) ** 2n), a.scale(c, 1n, BigInt(n + 1) ** 2n));
      if (a.sub(next, gain).n > 0n) {
        best = i;
        gain = next;
      }
    }
    if (best < 0) break;
    counts[best]!++;
    used++;
    bound = total(counts);
  }
  if (a.sub(bound, tol).n > 0n)
    return { status: 'declared-substep-cap-insufficient' as const, scope, certificate: null };
  const split = r.steps.flatMap((step, i) =>
    Array.from({ length: counts[i]! }, () => ({
      ...step,
      stepDenominator: step.stepDenominator * counts[i]!,
    })),
  );
  const remaining = r.maxWork - requiredWork;
  if (remaining < 1) return { status: 'work-budget-exhausted' as const, scope, certificate: null };
  const refined = certifyPassiveMidpointPiecewiseError({ ...r, steps: split, maxWork: remaining });
  if (refined.certificate === null)
    return { status: 'work-budget-exhausted' as const, scope, certificate: null };
  const independent = a.f(
    BigInt(refined.certificate.cumulativeOperatorNormErrorUpper.numerator),
    BigInt(refined.certificate.cumulativeOperatorNormErrorUpper.denominator),
  );
  if (a.sub(independent, bound).n !== 0n || a.sub(independent, tol).n > 0n)
    throw new Error('Refined passive midpoint allocation bound replay mismatch');
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      substepsPerInterval: counts,
      totalSubsteps: used,
      uncappedErrorUpper: serializeSignedRational(bound),
      baseProof: base,
      refined: refined.certificate,
      work: requiredWork + refined.requiredWork,
    },
  };
}

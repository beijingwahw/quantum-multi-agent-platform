import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
import type { ProbabilityFractionInput } from './independent-hit-probability-budget.js';
import { parseExactProbabilityFraction } from './exact-probability.js';

/** Exact ideal probability/fidelity ledger for arXiv:2612.40595v1
 * compute-mark-uncompute versus ancilla interference with applied complex
 * cancellation coefficient beta. Fresh controlled preparations and a stable
 * relative phase are model assumptions; not inferred from copies alone. */
export interface PhaseCalibratedProjectionRequest {
  readonly contextId: string;
  readonly referencePreparationId: string;
  readonly inputPreparationId: string;
  readonly relativePhaseFrame: string;
  readonly trueOverlap: GaussianRationalInput;
  readonly appliedCoefficient: GaussianRationalInput;
  readonly maxResidualProbability: ProbabilityFractionInput;
  readonly costs: {
    readonly directPerAttempt: number;
    readonly interferencePerAttempt: number;
    readonly calibrationTotal: number;
    readonly qualifiedOutputs: number;
  };
  readonly maxRationalBits: number;
}
const arr = (x: unknown): boolean => Array.isArray(x);
const label = (x: unknown): x is string =>
  typeof x === 'string' && x.trim().length > 0 && x.length <= 1024;
export function evaluatePhaseCalibratedProjection(r: PhaseCalibratedProjectionRequest) {
  if (
    ![r.contextId, r.referencePreparationId, r.inputPreparationId, r.relativePhaseFrame].every(
      label,
    ) ||
    !Number.isSafeInteger(r.costs.directPerAttempt) ||
    r.costs.directPerAttempt < 1 ||
    !Number.isSafeInteger(r.costs.interferencePerAttempt) ||
    r.costs.interferencePerAttempt < 1 ||
    !Number.isSafeInteger(r.costs.calibrationTotal) ||
    r.costs.calibrationTotal < 0 ||
    !Number.isSafeInteger(r.costs.qualifiedOutputs) ||
    r.costs.qualifiedOutputs < 1
  )
    throw new RangeError('Invalid matched projection cost and phase context');
  const a = boundedComplexRational(r.maxRationalBits),
    alpha = a.pc(r.trueOverlap),
    beta = a.pc(r.appliedCoefficient);
  const r2 = a.norm(alpha),
    b2 = a.norm(beta),
    one = a.f(1n),
    orth = a.sub(one, r2);
  a.contraction(r2);
  a.contraction(b2);
  const difference = { re: a.sub(alpha.re, beta.re), im: a.sub(alpha.im, beta.im) },
    err = a.norm(difference);
  const norm = a.add(orth, err),
    normalization = a.scale(a.add(one, b2), 2n);
  const divide = (x: SignedRational, y: SignedRational) => a.mul(x, a.f(y.d, y.n));
  const success = divide(norm, normalization);
  a.contraction(success);
  const joint = divide(orth, normalization);
  const tolerance = parseExactProbabilityFraction(
    r.maxResidualProbability.numerator,
    r.maxResidualProbability.denominator,
    r.maxRationalBits,
  );
  const limit = a.f(tolerance.p, tolerance.q);
  const leakage = norm.n === 0n ? null : divide(err, norm);
  const qualified = orth.n > 0n && leakage !== null && a.sub(limit, leakage).n >= 0n;
  const directCost = orth.n === 0n ? null : divide(a.f(BigInt(r.costs.directPerAttempt)), orth);
  const interferenceCost =
    !qualified || success.n === 0n
      ? null
      : a.add(
          divide(a.f(BigInt(r.costs.interferencePerAttempt)), success),
          a.f(BigInt(r.costs.calibrationTotal), BigInt(r.costs.qualifiedOutputs)),
        );
  const preference =
    r2.n === 0n
      ? 'bypass-already-orthogonal'
      : directCost === null
        ? null
        : interferenceCost === null
          ? 'direct'
          : a.sub(interferenceCost, directCost).n < 0n
            ? 'interference'
            : a.sub(interferenceCost, directCost).n > 0n
              ? 'direct'
              : 'tie';
  const serialize = (v: SignedRational | null) => (v === null ? null : serializeSignedRational(v));
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify([
          r.contextId,
          r.referencePreparationId,
          r.inputPreparationId,
          r.relativePhaseFrame,
          a.serialize(alpha),
          a.serialize(beta),
          serialize(limit),
          [
            r.costs.directPerAttempt,
            r.costs.interferencePerAttempt,
            r.costs.calibrationTotal,
            r.costs.qualifiedOutputs,
          ],
        ]),
      )
      .digest('hex'),
    status:
      orth.n === 0n
        ? 'zero-ideal-orthogonal-component'
        : qualified
          ? 'qualified-projection'
          : 'calibration-error-exceeds-tolerance',
    directSuccess: serialize(orth),
    interferenceSuccess: serialize(success),
    interferenceOrthogonalJointMass: serialize(joint),
    conditionalResidual: serialize(leakage),
    conditionalProjectionFidelity: leakage === null ? null : serialize(a.sub(one, leakage)),
    exactCancellation: err.n === 0n,
    qualified,
    alreadyOrthogonal: r2.n === 0n,
    directExpectedCostPerOutput: serialize(directCost),
    interferenceExpectedCostPerQualifiedOutput: serialize(interferenceCost),
    preferredDeclaredCostRoute: preference,
    scope: 'ideal-phase-stable-controlled-preparations-fixed-law' as const,
  };
}

export interface AncillaQuadratureCalibrationRequest {
  readonly contextId: string;
  readonly referencePreparationId: string;
  readonly inputPreparationId: string;
  readonly relativePhaseFrame: string;
  /** Known amplitude tan(theta/2)>0 in both independently sampled settings. */
  readonly calibrationAmplitude: ProbabilityFractionInput;
  readonly quadratures: ReadonlyArray<{
    readonly batchId: string;
    readonly setting: 'zero' | 'pi-over-two';
    readonly shots: number;
    readonly zeroCounts: number;
    readonly radius: ProbabilityFractionInput;
  }>;
  readonly maxCalibrationFailureProbability: ProbabilityFractionInput;
  readonly appliedCoefficient: GaussianRationalInput;
  readonly maxResidualProbability: ProbabilityFractionInput;
  readonly maxRationalBits: number;
}
/** Simultaneous rational confidence box from raw ancilla outcomes, using
 * Hoeffding and e^-x <= (1+x/32)^-32. The union bound does not assume
 * independence between the two groups; IID trials and stable preparations
 * within each setting are declared assumptions. No angle point estimate is
 * treated as exact, and phase ill-conditioning at low amplitude is visible. */
export function certifyAncillaQuadratureCalibration(r: AncillaQuadratureCalibrationRequest) {
  if (
    ![r.contextId, r.referencePreparationId, r.inputPreparationId, r.relativePhaseFrame].every(
      label,
    ) ||
    !arr(r.quadratures) ||
    r.quadratures.length !== 2
  )
    throw new RangeError('Invalid phase calibration context');
  const a = boundedComplexRational(r.maxRationalBits),
    one = a.f(1n),
    zero = a.f(0n),
    negativeOne = a.f(-1n);
  const fraction = (v: ProbabilityFractionInput) => {
    const p = parseExactProbabilityFraction(v.numerator, v.denominator, r.maxRationalBits);
    return a.f(p.p, p.q);
  };
  const cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  const min = (x: SignedRational, y: SignedRational) => (cmp(x, y) <= 0n ? x : y);
  const max = (x: SignedRational, y: SignedRational) => (cmp(x, y) >= 0n ? x : y);
  const square = (x: SignedRational) => a.mul(x, x);
  const divide = (x: SignedRational, y: SignedRational) => a.mul(x, a.f(y.d, y.n));
  const t = fraction(r.calibrationAmplitude);
  if (t.n === 0n) throw new RangeError('Zero calibration amplitude carries no phase information');
  const scale = divide(a.add(one, square(t)), a.scale(t, 2n));
  const ids = new Set<string>(),
    settings = new Set<string>();
  let failure = zero;
  const groups = Array.from(r.quadratures, (g) => {
    const raw: unknown = g;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !label(g.batchId) ||
      ids.has(g.batchId) ||
      !['zero', 'pi-over-two'].includes(g.setting) ||
      settings.has(g.setting) ||
      !Number.isSafeInteger(g.shots) ||
      g.shots < 1 ||
      !Number.isSafeInteger(g.zeroCounts) ||
      g.zeroCounts < 0 ||
      g.zeroCounts > g.shots
    )
      throw new RangeError('Invalid or reused raw calibration cohort');
    ids.add(g.batchId);
    settings.add(g.setting);
    const radius = fraction(g.radius);
    if (radius.n === 0n) throw new RangeError('Positive finite-shot radius required');
    const empirical = a.f(BigInt(g.zeroCounts), BigInt(g.shots));
    const lo = max(zero, a.sub(empirical, radius)),
      hi = min(one, a.add(empirical, radius));
    // x=2 N radius^2. Bound the exponential using 32 exact Bernoulli factors.
    let denominator = a.add(one, a.scale(square(radius), 2n * BigInt(g.shots), 32n));
    for (let i = 0; i < 5; i++) denominator = square(denominator);
    const tail = min(one, divide(a.f(2n), denominator));
    failure = a.add(failure, tail);
    const lower = max(negativeOne, a.mul(scale, a.sub(one, a.scale(hi, 2n)))),
      upper = min(one, a.mul(scale, a.sub(one, a.scale(lo, 2n))));
    if (cmp(lower, upper) > 0n)
      throw new RangeError('Quadrature interval inconsistent with physical overlap');
    return {
      setting: g.setting,
      batchId: g.batchId,
      shots: g.shots,
      zeroCounts: g.zeroCounts,
      radius,
      lower,
      upper,
      tail,
    };
  });
  const upperFailure = min(one, failure),
    allowedFailure = fraction(r.maxCalibrationFailureProbability),
    confidenceCertified = cmp(upperFailure, allowedFailure) <= 0n;
  const real = groups.find((g) => g.setting === 'zero')!,
    imag = groups.find((g) => g.setting === 'pi-over-two')!;
  const squareRange = (lo: SignedRational, hi: SignedRational) => {
    if (cmp(lo, hi) > 0n) throw new Error('Reversed interval');
    return {
      lower: lo.n <= 0n && hi.n >= 0n ? zero : min(square(lo), square(hi)),
      upper: max(square(lo), square(hi)),
    };
  };
  const reRange = squareRange(real.lower, real.upper),
    imRange = squareRange(imag.lower, imag.upper);
  const normMin = a.add(reRange.lower, imRange.lower);
  if (cmp(normMin, one) > 0n) throw new RangeError('Calibration box misses physical unit disk');
  const orthLower = a.sub(one, min(one, a.add(reRange.upper, imRange.upper)));
  const beta = a.pc(r.appliedCoefficient),
    b2 = a.norm(beta);
  a.contraction(b2);
  const eRe = squareRange(a.sub(real.lower, beta.re), a.sub(real.upper, beta.re)),
    eIm = squareRange(a.sub(imag.lower, beta.im), a.sub(imag.upper, beta.im));
  const errUpper = a.add(eRe.upper, eIm.upper),
    errLower = a.add(eRe.lower, eIm.lower),
    denominator = a.add(orthLower, errUpper);
  const residualUpper = denominator.n === 0n ? null : divide(errUpper, denominator);
  const qLower = divide(a.add(orthLower, errLower), a.scale(a.add(one, b2), 2n));
  const residualTolerance = fraction(r.maxResidualProbability);
  const qualified =
    confidenceCertified &&
    orthLower.n > 0n &&
    residualUpper !== null &&
    cmp(residualUpper, residualTolerance) <= 0n;
  const ser = serializeSignedRational;
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify([
          r.contextId,
          r.referencePreparationId,
          r.inputPreparationId,
          r.relativePhaseFrame,
          ser(t),
          groups.map((g) => [g.setting, g.batchId, g.shots, g.zeroCounts, ser(g.radius)]),
          ser(allowedFailure),
          a.serialize(beta),
          ser(residualTolerance),
        ]),
      )
      .digest('hex'),
    confidenceCertified,
    calibrationFailureUpperBound: ser(upperFailure),
    overlapBox: {
      real: { lower: ser(real.lower), upper: ser(real.upper) },
      imaginary: { lower: ser(imag.lower), upper: ser(imag.upper) },
    },
    idealOrthogonalMassLowerBound: ser(orthLower),
    interferenceSuccessLowerBound: ser(qLower),
    conditionalResidualUpperBound: residualUpper === null ? null : ser(residualUpper),
    qualified,
    scope: 'raw-ancilla-quadratures-simultaneous-confidence-stable-frame' as const,
  };
}

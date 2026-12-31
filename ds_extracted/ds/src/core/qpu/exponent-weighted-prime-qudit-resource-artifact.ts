import { createHash } from 'node:crypto';
import {
  evaluateExponentWeightedPrimeQuditDistillation,
  type ExponentWeightedPrimeQuditDistillationRequest,
} from '../../research/exponent-weighted-prime-qudit-distillation.js';
import { verifyExponentWeightedPrimeQuditDistillation } from '../../research/exponent-weighted-prime-qudit-distillation-replay.js';
import {
  certifyExponentWeightedPrimeQuditZDistance,
  type ExponentWeightedPrimeQuditZDistanceRequest,
} from '../../research/exponent-weighted-prime-qudit-z-distance.js';
import { verifyExponentWeightedPrimeQuditZDistance } from '../../research/exponent-weighted-prime-qudit-z-distance-replay.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ExponentWeightedPrimeQuditResourceArtifactRequest {
  readonly distribution: ExponentWeightedPrimeQuditDistillationRequest;
  readonly distance: Omit<ExponentWeightedPrimeQuditZDistanceRequest, 'code'>;
  readonly minimumZDistance: number;
  readonly minimumAcceptance: Fraction;
  readonly maximumConditionalAverageLogicalError: Fraction;
  readonly maximumExpectedRawStatesPerOutput: Fraction;
  readonly maximumInputTypeClasses: number;
  readonly requireSublogarithmicExponent: boolean;
  readonly maxResourceIntegerBits: number;
}
/** Bound declared single-round raw magic-state demand and exact Z-error
 * distance/acceptance/conditional error. The algebraic gamma<1 condition
 * n < k*d is established only from the verified distance lower bound. */
export function compileExponentWeightedPrimeQuditResourceArtifact(
  input: ExponentWeightedPrimeQuditResourceArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-weighted-prime-qudit-single-round-ideal-Z-resource-planning' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.minimumZDistance, 1, 2048) ||
    !safe(r.maximumInputTypeClasses, 1, 30) ||
    !safe(r.maxResourceIntegerBits, 1, 32768) ||
    typeof r.requireSublogarithmicExponent !== 'boolean'
  )
    throw new RangeError('Invalid declared weighted qudit resource caps');
  const checked = (x: bigint) => {
    if (x.toString(2).length > r.maxResourceIntegerBits)
      throw new RangeError('Weighted resource integer cap exceeded');
    return x;
  };
  const parse = (x: Fraction) => {
    const max = Math.ceil(r.maxResourceIntegerBits / 3) + 2;
    if (
      typeof x.numerator !== 'string' ||
      typeof x.denominator !== 'string' ||
      x.numerator.length > max ||
      x.denominator.length > max ||
      !/^(0|[1-9][0-9]*)$/.test(x.numerator) ||
      !/^[1-9][0-9]*$/.test(x.denominator)
    )
      throw new RangeError('Invalid exact weighted resource fraction');
    return { n: checked(BigInt(x.numerator)), d: checked(BigInt(x.denominator)) };
  };
  const cmp = (a: { n: bigint; d: bigint }, b: { n: bigint; d: bigint }) => a.n * b.d - b.n * a.d;
  const min = parse(r.minimumAcceptance),
    maxError = parse(r.maximumConditionalAverageLogicalError),
    maxRaw = parse(r.maximumExpectedRawStatesPerOutput);
  if (min.n > min.d || maxError.n > maxError.d)
    throw new RangeError('Invalid weighted probability resource cap');
  const distribution = evaluateExponentWeightedPrimeQuditDistillation(r.distribution),
    distributionReplay = verifyExponentWeightedPrimeQuditDistillation(r.distribution, distribution),
    distanceRequest = { ...r.distance, code: r.distribution.code },
    distance = certifyExponentWeightedPrimeQuditZDistance(distanceRequest),
    distanceReplay = verifyExponentWeightedPrimeQuditZDistance(distanceRequest, distance);
  if (
    !distributionReplay.valid ||
    !distanceReplay.valid ||
    distribution.code.digest !== distance.code.digest
  )
    return {
      status: 'weighted-prime-qudit-resource-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const n = distribution.code.physicalInputs,
    k = distribution.code.logicalOutputs,
    acc = distribution.acceptance === null ? null : parse(distribution.acceptance),
    err =
      distribution.conditionalAverageLogicalError === null
        ? null
        : parse(distribution.conditionalAverageLogicalError);
  const raw =
    acc === null || acc.n === 0n
      ? null
      : { n: checked(BigInt(n) * acc.d), d: checked(BigInt(k) * acc.n) };
  const ratio = (x: { n: bigint; d: bigint } | null) => {
    if (!x) return null;
    let a = x.n,
      b = x.d;
    while (b !== 0n) [a, b] = [b, a % b];
    return { numerator: String(x.n / a), denominator: String(x.d / a) };
  };
  const minimumSublogarithmicExponentEstablished =
    distance.distanceLowerBound >= 2 && BigInt(k) * BigInt(distance.distanceLowerBound) > BigInt(n);
  const metrics = {
    physicalInputs: n,
    logicalOutputs: k,
    inputTypeClasses: distribution.code.inputTypeClasses.length,
    distanceLowerBound: distance.distanceLowerBound,
    distanceUpperBound: distance.distanceUpperBound,
    acceptance: distribution.acceptance,
    conditionalAverageLogicalError: distribution.conditionalAverageLogicalError,
    expectedRawStatesPerOutput: ratio(raw),
    sublogarithmicExponentEstablished: minimumSublogarithmicExponentEstablished,
  };
  const rejections = [];
  if (metrics.distanceLowerBound < r.minimumZDistance) rejections.push('Z-distance-lower-bound');
  if (acc === null || acc.n === 0n || cmp(acc, min) < 0n) rejections.push('acceptance-cap');
  if (err === null || cmp(err, maxError) > 0n)
    rejections.push('conditional-average-logical-error-cap');
  if (raw === null || cmp(raw, maxRaw) > 0n) rejections.push('expected-raw-states-cap');
  if (metrics.inputTypeClasses > r.maximumInputTypeClasses) rejections.push('input-type-class-cap');
  if (r.requireSublogarithmicExponent && !minimumSublogarithmicExponentEstablished)
    rejections.push('sublogarithmic-exponent-proof');
  const admitted = rejections.length === 0,
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          distribution.digest,
          distance,
          distributionReplay,
          distanceReplay,
          metrics,
          rejections,
        ]),
      )
      .digest('hex');
  return {
    status: 'compiled-verified-weighted-prime-qudit-resource-planning' as const,
    scope,
    certificate: {
      admitted,
      distribution,
      distance,
      distributionReplay,
      distanceReplay,
      metrics,
      rejections,
      artifactDigest,
      hardwareExecuted: false as const,
      circuitFaultToleranceEstablished: false as const,
      inputTypeConversionCostIncluded: false as const,
    },
  };
}

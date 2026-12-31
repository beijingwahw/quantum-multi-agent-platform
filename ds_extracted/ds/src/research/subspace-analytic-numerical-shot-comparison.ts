import {
  certifySubspaceSmallAngleObjectiveMass,
  type SubspaceSmallAngleObjectiveMassRequest,
} from './subspace-small-angle-objective-mass.js';
import { simulateSubspaceBasisSeededOrder } from './subspace-basis-seeded-order-simulation.js';
import { certifyExactIndependentShotMinimum } from './exact-independent-shot-minimum.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
export interface SubspaceAnalyticNumericalShotComparisonRequest extends SubspaceSmallAngleObjectiveMassRequest {
  readonly desiredAtLeastOneSuccess: { readonly numerator: string; readonly denominator: string };
  readonly maximumNumericalShots: number;
  readonly maxShotIntegerBits: number;
  readonly maxShotWork: number;
}
/** Compare a rigorous conservative analytical objective-event bound at an
 * exactly representable common angle with the actual numerical distribution
 * at the identical angle. The numerical minimum is not a physical theorem. */
export function compareSubspaceAnalyticNumericalShots(
  input: SubspaceAnalyticNumericalShotComparisonRequest,
) {
  const r = structuredClone(input),
    scope =
      'same-dyadic-angle-rigorous-event-bound-versus-actual-numerical-born-shot-model' as const;
  const analytic = certifySubspaceSmallAngleObjectiveMass({
    ...r,
    buildOptions: { ...r.buildOptions, objectivePrecision: 'exact-centered' },
  });
  if (analytic.certificate === null)
    return { status: 'analytic-objective-proof-withheld' as const, scope, certificate: null };
  const D = BigInt(analytic.certificate.commonAngle.denominator),
    scales = r.groupAngleMultipliers ?? r.layerGroups.map((g) => g.map(() => 1)),
    maxScale = Math.max(1, ...scales.flat());
  const exponent = Math.max(
    D === 1n ? 0 : (D & (D - 1n)) === 0n ? D.toString(2).length - 1 : D.toString(2).length,
    Math.ceil(Math.log2(maxScale)),
  );
  if (exponent > 1074)
    return { status: 'angle-not-binary64-representable' as const, scope, certificate: null };
  const beta = 2 ** -exponent,
    bits = r.maxProbabilityCertificateBits,
    target = parseExactProbabilityFraction(
      r.desiredAtLeastOneSuccess.numerator,
      r.desiredAtLeastOneSuccess.denominator,
      256,
    );
  let lower = exactProbability(0n, 1n, bits);
  try {
    for (const row of analytic.certificate.qualifying) {
      const c = BigInt(row.leadingCoefficientMagnitude),
        power = 2 * row.leadingOrder * exponent;
      if (power + 3 > bits)
        return {
          status: 'dyadic-event-probability-budget-exhausted' as const,
          scope,
          certificate: null,
        };
      lower = addExactProbability(
        lower,
        D === 1n
          ? exactProbability(1n, 1n, bits)
          : exactProbability(c * c, 4n << BigInt(power), bits),
        bits,
      );
    }
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return {
        status: 'dyadic-event-probability-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
  let sufficient: bigint | null;
  if (target.p === 0n) sufficient = 0n;
  else if (lower.p === 0n) sufficient = null;
  else if (lower.p === lower.q) sufficient = 1n;
  else if (target.p === target.q) sufficient = null;
  else {
    const n = target.p * lower.q,
      d = (target.q - target.p) * lower.p;
    sufficient = (n + d - 1n) / d;
  }
  const simulation = simulateSubspaceBasisSeededOrder({
    ...r,
    buildOptions: { ...r.buildOptions, objectivePrecision: 'exact-centered' },
    layers: r.layerGroups.map((g, i) => ({
      gamma: 0,
      mixers: g.map((group, j) => ({ group, beta: beta * scales[i]![j]! })),
    })),
  });
  if (simulation.evidence === null)
    return { status: 'numerical-circuit-withheld' as const, scope, certificate: null };
  if (simulation.evidence.modelDigest !== analytic.certificate.modelDigest)
    throw new Error('Analytic/numerical objective model identity mismatch');
  const qualifying = new Set(analytic.certificate.qualifying.map((x) => x.basisIndex));
  let total = 0n,
    success = 0n;
  for (const [i, v] of simulation.evidence.probabilities.entries()) {
    const mass = exactBinary64Units(v);
    total += mass;
    if (qualifying.has(i)) success += mass;
  }
  const numeric = exactProbability(success, total, 65536),
    rate = serializeExactProbability(numeric);
  const shots = certifyExactIndependentShotMinimum({
    perShotSuccess: rate,
    desiredAtLeastOneSuccess: r.desiredAtLeastOneSuccess,
    maximumShots: r.maximumNumericalShots,
    maxIntegerBits: r.maxShotIntegerBits,
    maxWork: r.maxShotWork,
  });
  return {
    status: 'compared' as const,
    scope,
    evidence: {
      modelDigest: analytic.certificate.modelDigest,
      dyadicAngle: { numerator: '1', denominator: (1n << BigInt(exponent)).toString() },
      analyticEventProbabilityLower: serializeExactProbability(lower),
      analyticSufficientShots: sufficient?.toString() ?? null,
      numericalEventProbability: rate,
      numericalObservationAtLeastAnalyticLower: numeric.p * lower.q >= lower.p * numeric.q,
      numericalShotStatus: shots.status,
      numericalMinimum: shots.certificate,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}

import {
  certifySubspaceSmallAngleNoncancellation,
  type SubspaceSmallAngleNoncancellationRequest,
} from './subspace-small-angle-noncancellation.js';
import { simulateSubspaceBasisSeededOrder } from './subspace-basis-seeded-order-simulation.js';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
/** Pick an exactly representable positive dyadic angle no larger than the
 * analytic rational bound, then separately observe the actual numerical
 * simulator. A finite-precision miss is reported, not used to invalidate
 * the analytic noncancellation proof. */
export function simulateSubspaceSmallAngleWitness(input: SubspaceSmallAngleNoncancellationRequest) {
  const r = structuredClone(input),
    buildOptions = { ...r.buildOptions, objectivePrecision: 'exact-centered' as const };
  const proof = certifySubspaceSmallAngleNoncancellation({ ...r, buildOptions }),
    scope =
      'analytic-positive-angle-witness-and-separate-numerical-fiber-replay-not-performance-guarantee' as const;
  if (proof.certificate === null)
    return { status: 'analytic-proof-withheld' as const, scope, evidence: null };
  const bound = BigInt(proof.certificate.commonPositiveAngleUpper.denominator);
  const baseExponent =
    bound === 1n
      ? 0
      : (bound & (bound - 1n)) === 0n
        ? bound.toString(2).length - 1
        : bound.toString(2).length;
  const maxScale = Math.max(1, ...proof.certificate.groupAngleMultipliers.flat());
  const exponent = Math.max(baseExponent, Math.ceil(Math.log2(maxScale)));
  if (exponent > 1074)
    return { status: 'angle-not-binary64-representable' as const, scope, evidence: null };
  const beta = 2 ** -exponent,
    k = proof.certificate.targetLeadingOrder,
    m = BigInt(proof.certificate.targetLeadingMultiplicity);
  const power = 2 * k * exponent;
  if (power + 3 > r.maxProbabilityCertificateBits)
    return { status: 'dyadic-probability-budget-exhausted' as const, scope, evidence: null };
  const analytic =
    proof.certificate.generatorNormSum === '0'
      ? exactProbability(1n, 1n, r.maxProbabilityCertificateBits)
      : exactProbability(m * m, 4n << BigInt(power), r.maxProbabilityCertificateBits);
  const replay = simulateSubspaceBasisSeededOrder({
    ...r,
    buildOptions,
    layers: r.layerGroups.map((groups, i) => ({
      gamma: 0,
      mixers: groups.map((group, j) => ({
        group,
        beta: beta * proof.certificate.groupAngleMultipliers[i]![j]!,
      })),
    })),
  });
  if (replay.evidence === null)
    return { status: 'numerical-replay-withheld' as const, scope, evidence: null };
  if (
    replay.evidence.modelDigest !== proof.certificate.modelDigest ||
    replay.evidence.structuralBound.diagnosticDigest !== proof.certificate.diagnosticDigest
  )
    throw new Error('Small-angle numerical replay model mismatch');
  const observed = replay.evidence.probabilities[r.targetBasisIndex]!;
  const observedUnits = exactBinary64Units(observed),
    unitDen = 1n << 1074n;
  return {
    status: 'simulated-with-analytic-witness' as const,
    scope,
    evidence: {
      analytic: proof.certificate,
      dyadicAngle: { numerator: '1', denominator: (1n << BigInt(exponent)).toString() },
      targetProbabilityAnalyticLower: serializeExactProbability(analytic),
      observedTargetProbability: observed,
      numericalObservationAtLeastAnalyticLower: observedUnits * analytic.q >= analytic.p * unitDen,
      numericalReplayIsNotAnalyticProof: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}

import { exactBinary64Units } from '../utils/exact-binary64.js';
import type { ExactColoredQuotaQuboRequest } from './exact-colored-quota-qubo.js';
import { certifyRoundedColoredQuotaIsing } from './rounded-colored-quota-ising.js';

export interface ColoredQuotaIsingRobustnessRequest extends ExactColoredQuotaQuboRequest {
  /** Same independent absolute uncertainty on all fields and all possible
   * pair couplers, including ones absent from the nominal manifest. */
  readonly declaredUniformRadius: number;
}

/** Sufficient strict open robustness radius for rounded quota Ising.
 * Includes arbitrary nonzero perturbations on nominally omitted couplers.
 * This is a declared-model bound, never an actual device calibration. */
export function certifyColoredQuotaIsingRobustness(r: ColoredQuotaIsingRobustnessRequest) {
  if (!Number.isFinite(r.declaredUniformRadius) || r.declaredUniformRadius < 0)
    throw new RangeError('Invalid declared quota Ising uncertainty radius');
  const rounded = certifyRoundedColoredQuotaIsing(r);
  const scope =
    'sufficient-all-field-all-pair-uniform-box-radius-not-device-noise-calibration' as const;
  if (rounded.model === null) return { status: rounded.status, scope, model: null, proof: null };
  const proof = rounded.proof,
    model = rounded.model;
  const hard = BigInt(proof.strictConstraintGapLowerNumerator),
    welfare =
      proof.distinctWelfareGapLowerNumerator === null
        ? hard
        : BigInt(proof.distinctWelfareGapLowerNumerator);
  const residual =
    (hard < welfare ? hard : welfare) - BigInt(proof.pairwiseRoundingErrorUpperNumerator);
  const features = model.variables + (model.variables * (model.variables - 1)) / 2;
  const divisor = 2n * BigInt(features);
  const requested = 4n * exactBinary64Units(r.declaredUniformRadius);
  const margin = residual - divisor * requested;
  const evidence = {
    exponent2: -1076 as const,
    allPotentialNonconstantFeatures: features,
    openRadiusCeiling: {
      numerator: residual.toString(),
      denominator: divisor.toString(),
      exponent2: -1076 as const,
    },
    requestedRadiusNumerator: requested.toString(),
    remainingPairwiseOrderMarginNumerator: margin.toString(),
    sourceRoundedModelDigest: model.digest,
    quantumAdvantageClaimAllowed: false as const,
  };
  if (margin <= 0n)
    return {
      status: 'declared-radius-not-certified' as const,
      scope,
      model: null,
      proof: evidence,
    };
  return { status: 'certified' as const, scope, model, proof: evidence };
}

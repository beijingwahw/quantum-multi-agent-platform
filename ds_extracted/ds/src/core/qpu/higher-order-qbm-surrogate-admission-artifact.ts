import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { certifyHigherOrderQbmSurrogateGap } from '../../research/higher-order-qbm-surrogate-gap.js';
import { verifyHigherOrderQbmSurrogateGap } from '../../research/higher-order-qbm-surrogate-gap-replay.js';
import {
  compileHigherOrderQbmGibbsPlanningArtifact,
  type HigherOrderQbmGibbsPlanningArtifactRequest,
} from './higher-order-qbm-gibbs-planning-artifact.js';
import { verifyHigherOrderQbmGibbsPlanningArtifact } from './higher-order-qbm-gibbs-planning-artifact-replay.js';
export interface HigherOrderQbmSurrogateAdmissionArtifactRequest {
  readonly preparation: HigherOrderQbmGibbsPlanningArtifactRequest;
  readonly maximumTaylorOrder: number;
  readonly maximumMatrixProducts: number;
  readonly maximumAbsoluteLabelProbabilityGap: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Require both independently verified preparation caps and an exact
 * bounded absolute probability-gap guarantee before treating the
 * projected Gibbs surrogate as a sufficiently close label-probability
 * approximation. This never certifies the noncommuting loss gradient. */
export function compileHigherOrderQbmSurrogateAdmissionArtifact(
  input: HigherOrderQbmSurrogateAdmissionArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-higher-order-QBM-surrogate-probability-admission' as const,
    A = boundedComplexRational(r.preparation.denseRequest.model.maximumIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cap = f(r.maximumAbsoluteLabelProbabilityGap);
  if (cap.n < 0n || cap.n > cap.d) throw new RangeError('Invalid surrogate probability gap cap');
  const preparation = compileHigherOrderQbmGibbsPlanningArtifact(r.preparation),
    prepReplay = verifyHigherOrderQbmGibbsPlanningArtifact(r.preparation, preparation),
    gapRequest = {
      denseRequest: r.preparation.denseRequest,
      denseProof: r.preparation.denseProof,
      inverseTemperature: r.preparation.inverseTemperature,
      maximumTaylorOrder: r.maximumTaylorOrder,
      maximumMatrixProducts: r.maximumMatrixProducts,
    },
    gap = certifyHigherOrderQbmSurrogateGap(gapRequest),
    gapReplay = verifyHigherOrderQbmSurrogateGap(gapRequest, gap);
  if (!prepReplay.certificate || !gapReplay.certificate)
    return {
      status: 'higher-order-QBM-surrogate-admission-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const x = gapReplay.certificate.trueLabelProbability,
    y = gapReplay.certificate.projectedSurrogateProbability,
    cmp = (a: { n: bigint; d: bigint }, b: { n: bigint; d: bigint }) => a.n * b.d - b.n * a.d,
    zero = A.f(0n),
    upper1 = A.sub(f(x.upper), f(y.lower)),
    upper2 = A.sub(f(y.upper), f(x.lower)),
    rawUpper = cmp(upper1, upper2) > 0n ? upper1 : upper2,
    lower1 = A.sub(f(x.lower), f(y.upper)),
    lower2 = A.sub(f(y.lower), f(x.upper)),
    lower = [zero, lower1, lower2].reduce((a, b) => (cmp(a, b) >= 0n ? a : b)),
    upper = cmp(rawUpper, A.f(1n)) > 0n ? A.f(1n) : rawUpper;
  const decision = !prepReplay.certificate.admitted
      ? ('withhold-preparation-caps' as const)
      : cmp(lower, cap) > 0n
        ? ('reject-proven-surrogate-gap' as const)
        : cmp(upper, cap) <= 0n
          ? ('admit-bounded-label-probability-surrogate' as const)
          : ('withhold-unresolved-surrogate-gap' as const),
    bounds = { lower: serializeSignedRational(lower), upper: serializeSignedRational(upper) },
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, prepReplay.certificate, gapReplay.certificate, bounds, decision]))
      .digest('hex');
  return {
    status: 'compiled-verified-higher-order-QBM-surrogate-admission' as const,
    scope,
    certificate: {
      decision,
      absoluteProbabilityGap: bounds,
      preparationProof: preparation,
      independentPreparationReplay: prepReplay,
      gapProof: gap,
      independentGapReplay: gapReplay,
      artifactDigest,
      exactLossGradientEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}

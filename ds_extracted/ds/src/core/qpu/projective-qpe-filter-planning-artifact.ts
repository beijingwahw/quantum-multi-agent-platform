import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import {
  optimizeProjectiveQpeFilters,
  type ProjectiveQpeFilterOptimizationRequest,
} from '../../research/projective-qpe-filter-optimization.js';
import { verifyProjectiveQpeFilterOptimization } from '../../research/projective-qpe-filter-optimization-replay.js';
export interface ProjectiveQpeFilterPlanningArtifactRequest {
  readonly optimization: ProjectiveQpeFilterOptimizationRequest;
  readonly maxIndependentWork: number;
  readonly maximumExpectedResourcePerQualified: {
    readonly numerator: string;
    readonly denominator: string;
  };
}
/** Admit independently proved finite diagonal filter selection under
 * original probability, peak, primary and independent work caps and
 * the exact expected tick or qubit-tick resource cap. */
export function compileProjectiveQpeFilterPlanningArtifact(
  input: ProjectiveQpeFilterPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-declared-projective-qpe-filter-resource-planning' as const;
  const a = boundedComplexRational(r.optimization.ledger.maxRationalBits);
  const cap = a.pc({
    realNumerator: r.maximumExpectedResourcePerQualified.numerator,
    imaginaryNumerator: 0,
    denominator: r.maximumExpectedResourcePerQualified.denominator,
  }).re;
  if (
    cap.n < 0n ||
    !Number.isSafeInteger(r.maxIndependentWork) ||
    r.maxIndependentWork < 1 ||
    r.maxIndependentWork > 20000000
  )
    throw new RangeError('Invalid projective QPE planning caps');
  const proof = optimizeProjectiveQpeFilters(r.optimization),
    replay = verifyProjectiveQpeFilterOptimization(r.optimization, proof, r.maxIndependentWork);
  if (!replay.valid || replay.status !== 'verified')
    return {
      status: 'projective-qpe-filter-resource-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const optimum = proof.optimum,
    metrics =
      optimum === null
        ? null
        : {
            order: optimum.order,
            expectedResourcePerQualified:
              r.optimization.objective === 'ticks'
                ? optimum.replay.projected.expectedTicksPerQualified
                : optimum.replay.projected.expectedVolumePerQualified,
            peakPhysicalQubits: optimum.replay.projected.peakPhysicalQubits,
            jointQualifiedProbability: optimum.replay.projected.jointQualifiedProbability,
          };
  const rejections = [];
  if (!metrics?.expectedResourcePerQualified) rejections.push('no-qualified-route');
  else {
    const cost = a.pc({
      realNumerator: metrics.expectedResourcePerQualified.numerator,
      imaginaryNumerator: 0,
      denominator: metrics.expectedResourcePerQualified.denominator,
    }).re;
    if (a.sub(cost, cap).n > 0n) rejections.push('expected-resource-cap');
  }
  const admitted = rejections.length === 0,
    selectedOrder = admitted ? optimum!.order : null;
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proof, replay, metrics, rejections, selectedOrder]))
    .digest('hex');
  return {
    status: 'compiled-verified-projective-qpe-filter-planning' as const,
    scope,
    certificate: {
      admitted,
      proof,
      replay,
      metrics,
      rejections,
      selectedOrder,
      artifactDigest,
      hardwareExecuted: false as const,
      globalPhaseEstimationPerformanceProved: false as const,
    },
  };
}

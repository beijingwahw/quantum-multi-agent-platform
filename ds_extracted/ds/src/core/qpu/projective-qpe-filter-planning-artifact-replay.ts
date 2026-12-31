import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyProjectiveQpeFilterOptimization } from '../../research/projective-qpe-filter-optimization-replay.js';
import type {
  ProjectiveQpeFilterPlanningArtifactRequest,
  compileProjectiveQpeFilterPlanningArtifact,
} from './projective-qpe-filter-planning-artifact.js';
export type ProjectiveQpeFilterPlanningArtifactReport = ReturnType<
  typeof compileProjectiveQpeFilterPlanningArtifact
>;
export function verifyProjectiveQpeFilterPlanningArtifact(
  input: ProjectiveQpeFilterPlanningArtifactRequest,
  claimed: ProjectiveQpeFilterPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const a = boundedComplexRational(r.optimization.ledger.maxRationalBits),
      cap = a.pc({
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
      return mismatch('Invalid original expected resource cap');
    const replay = verifyProjectiveQpeFilterOptimization(
      r.optimization,
      c.proof,
      r.maxIndependentWork,
    );
    if (!replay.valid || replay.status !== 'verified')
      return mismatch(replay.error ?? 'Original QPE subset proof withheld');
    const optimum = c.proof.optimum,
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
    const cost = metrics?.expectedResourcePerQualified;
    const rejections =
      cost === null || cost === undefined
        ? ['no-qualified-route']
        : BigInt(cost.numerator) * cap.d > cap.n * BigInt(cost.denominator)
          ? ['expected-resource-cap']
          : [];
    const admitted = rejections.length === 0,
      selectedOrder = admitted ? optimum!.order : null;
    const artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, c.proof, replay, metrics, rejections, selectedOrder]))
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-projective-qpe-filter-planning') ||
      !Object.is(p.scope, 'verified-declared-projective-qpe-filter-resource-planning') ||
      JSON.stringify([
        c.admitted,
        c.replay,
        c.metrics,
        c.rejections,
        c.selectedOrder,
        c.artifactDigest,
        c.hardwareExecuted,
        c.globalPhaseEstimationPerformanceProved,
      ]) !==
        JSON.stringify([
          admitted,
          replay,
          metrics,
          rejections,
          selectedOrder,
          artifactDigest,
          false,
          false,
        ])
    )
      return mismatch('Original QPE planning resource admission or scope binding differs');
    return {
      status: 'verified-projective-qpe-filter-planning' as const,
      certificate: {
        admitted,
        metrics,
        rejections,
        artifactDigest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}

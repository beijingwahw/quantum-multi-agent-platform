import { createHash } from 'node:crypto';
import { verifyQepGroupedDyadicConfidenceOptimization } from '../../research/qep-grouped-dyadic-confidence-optimization-replay.js';
import { verifyQepGroupedDyadicResourceCap } from '../../research/qep-grouped-dyadic-resource-cap-replay.js';
import { verifyQepAnticommutingPauliSearch } from '../../research/qep-anticommuting-pauli-search-replay.js';
import { verifyQepQubitwiseMeasurementGroups } from '../../research/qep-qubitwise-measurement-groups-replay.js';
import type {
  QepDyadicGradientPlanningArtifactRequest,
  compileQepDyadicGradientPlanningArtifact,
} from './qep-dyadic-gradient-planning-artifact.js';
export type QepDyadicGradientPlanningArtifactReport = ReturnType<
  typeof compileQepDyadicGradientPlanningArtifact
>;
/** Recompute the bounded allocation menu and capped optimum, check
 * separately verified fixed coupling and grouping resource values, and
 * verify the request-bound core admission. */
export function verifyQepDyadicGradientPlanningArtifact(
  input: QepDyadicGradientPlanningArtifactRequest,
  claimed: QepDyadicGradientPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumFixedCouplingCost) ||
    r.maximumFixedCouplingCost < 0 ||
    !Number.isSafeInteger(r.maximumProductBasisGroups) ||
    r.maximumProductBasisGroups < 1 ||
    r.maximumProductBasisGroups > 20
  )
    throw new RangeError('Invalid QEP dyadic planning replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    allocation = verifyQepGroupedDyadicConfidenceOptimization(
      r.allocationRequest,
      c.allocationProof,
    );
  if (!allocation.certificate) return mismatch('complete dyadic confidence menu withheld');
  const cap = verifyQepGroupedDyadicResourceCap(
    {
      allocationRequest: r.allocationRequest,
      allocationProof: c.allocationProof,
      maximumTotalMeasuredCopies: r.maximumTotalMeasuredCopies,
      maximumTotalInteractionApplications: r.maximumTotalInteractionApplications,
      maximumCapTransitions: r.maximumCapTransitions,
    },
    c.resourceCapProof,
  );
  if (!cap.certificate) return mismatch('independent capped optimum withheld');
  const g = r.allocationRequest.groupsRequest,
    coupling = verifyQepAnticommutingPauliSearch(g.couplingRequest, g.couplingProof),
    groups = verifyQepQubitwiseMeasurementGroups(g, r.allocationRequest.groupsProof);
  if (
    coupling.status !== 'verified-QEP-anticommutation-complete-census' ||
    coupling.certificate.minimumCost === null ||
    !groups.certificate
  )
    return mismatch('fixed coupling or group evidence withheld');
  const rejections = [
      ...(coupling.certificate.minimumCost > r.maximumFixedCouplingCost
        ? ['fixed-Pauli-coupling-cost']
        : []),
      ...(groups.certificate.minimumProductBasisGroups > r.maximumProductBasisGroups
        ? ['product-basis-group-count']
        : []),
      ...(cap.certificate.selected === null
        ? ['no-feasible-bounded-dyadic-resource-allocation']
        : []),
    ],
    admitted = rejections.length === 0,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, allocation.certificate, cap.certificate, rejections]))
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-QEP-dyadic-gradient-planning') ||
    !Object.is(p.scope, 'verified-QEP-resource-capped-dyadic-gradient-planning') ||
    JSON.stringify([
      c.admitted,
      c.rejections,
      c.independentAllocationReplay,
      c.independentResourceCapReplay,
      c.artifactDigest,
      c.globallyOptimalRealConfidenceAllocationEstablished,
      c.actualGradientMeasured,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([admitted, rejections, allocation, cap, artifactDigest, false, false, false])
  )
    return mismatch('dyadic gradient planning caps or digest differs');
  return {
    status: 'verified-QEP-dyadic-gradient-planning' as const,
    certificate: { admitted, rejections, artifactDigest, hardwareExecuted: false as const },
  };
}

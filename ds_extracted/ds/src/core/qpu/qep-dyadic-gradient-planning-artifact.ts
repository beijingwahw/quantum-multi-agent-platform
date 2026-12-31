import { createHash } from 'node:crypto';
import {
  certifyQepGroupedDyadicConfidenceOptimization,
  type QepGroupedDyadicConfidenceOptimizationRequest,
} from '../../research/qep-grouped-dyadic-confidence-optimization.js';
import { verifyQepGroupedDyadicConfidenceOptimization } from '../../research/qep-grouped-dyadic-confidence-optimization-replay.js';
import {
  certifyQepGroupedDyadicResourceCap,
  type QepGroupedDyadicResourceCapRequest,
} from '../../research/qep-grouped-dyadic-resource-cap.js';
import { verifyQepGroupedDyadicResourceCap } from '../../research/qep-grouped-dyadic-resource-cap-replay.js';
export interface QepDyadicGradientPlanningArtifactRequest extends Omit<
  QepGroupedDyadicResourceCapRequest,
  'allocationProof'
> {
  readonly maximumFixedCouplingCost: number;
  readonly maximumProductBasisGroups: number;
}
/** Bind the independently verified finite dyadic confidence menu and
 * resource-capped allocation to the exact coupling/group proof and
 * declared ancillary coupling and product-basis budgets. */
export function compileQepDyadicGradientPlanningArtifact(
  input: QepDyadicGradientPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-QEP-resource-capped-dyadic-gradient-planning' as const;
  if (
    !Number.isSafeInteger(r.maximumFixedCouplingCost) ||
    r.maximumFixedCouplingCost < 0 ||
    !Number.isSafeInteger(r.maximumProductBasisGroups) ||
    r.maximumProductBasisGroups < 1 ||
    r.maximumProductBasisGroups > 20
  )
    throw new RangeError('Invalid QEP dyadic planning caps');
  const allocation = certifyQepGroupedDyadicConfidenceOptimization(r.allocationRequest),
    allocationReplay = verifyQepGroupedDyadicConfidenceOptimization(
      r.allocationRequest,
      allocation,
    );
  if (!allocationReplay.certificate)
    return {
      status: 'QEP-dyadic-planning-allocation-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const capRequest = {
      allocationRequest: r.allocationRequest,
      allocationProof: allocation,
      maximumTotalMeasuredCopies: r.maximumTotalMeasuredCopies,
      maximumTotalInteractionApplications: r.maximumTotalInteractionApplications,
      maximumCapTransitions: r.maximumCapTransitions,
    },
    cap = certifyQepGroupedDyadicResourceCap(capRequest),
    capReplay = verifyQepGroupedDyadicResourceCap(capRequest, cap);
  if (!capReplay.certificate)
    return {
      status: 'QEP-dyadic-planning-resource-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const request: QepGroupedDyadicConfidenceOptimizationRequest = r.allocationRequest,
    group = request.groupsProof.certificate,
    coupling = request.groupsRequest.couplingProof.certificate;
  if (
    !group ||
    request.groupsRequest.couplingProof.status !==
      'certified-QEP-anticommutation-complete-census' ||
    !coupling ||
    !('minimumCost' in coupling) ||
    coupling.minimumCost === null
  )
    return {
      status: 'QEP-dyadic-planning-coupling-group-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const rejections = [];
  if (coupling.minimumCost > r.maximumFixedCouplingCost)
    rejections.push('fixed-Pauli-coupling-cost');
  if (group.minimumProductBasisGroups > r.maximumProductBasisGroups)
    rejections.push('product-basis-group-count');
  if (capReplay.certificate.selected === null)
    rejections.push('no-feasible-bounded-dyadic-resource-allocation');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, allocationReplay.certificate, capReplay.certificate, rejections]))
    .digest('hex');
  return {
    status: 'compiled-verified-QEP-dyadic-gradient-planning' as const,
    scope,
    certificate: {
      admitted: rejections.length === 0,
      rejections,
      allocationProof: allocation,
      independentAllocationReplay: allocationReplay,
      resourceCapProof: cap,
      independentResourceCapReplay: capReplay,
      artifactDigest,
      globallyOptimalRealConfidenceAllocationEstablished: false as const,
      actualGradientMeasured: false as const,
      hardwareExecuted: false as const,
    },
  };
}

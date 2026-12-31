import { createHash } from 'node:crypto';
import { verifyQepAnticommutingPauliSearch } from '../../research/qep-anticommuting-pauli-search-replay.js';
import { verifyQepQubitwiseMeasurementGroups } from '../../research/qep-qubitwise-measurement-groups-replay.js';
import { verifyQepGroupedGradientBudget } from '../../research/qep-grouped-gradient-budget-replay.js';
import type {
  QepGroupedGradientPlanningArtifactRequest,
  compileQepGroupedGradientPlanningArtifact,
} from './qep-grouped-gradient-planning-artifact.js';
export type QepGroupedGradientPlanningArtifactReport = ReturnType<
  typeof compileQepGroupedGradientPlanningArtifact
>;
/** Replay the same fixed coupling, complete product-basis group and
 * confidence/copy certificate, independently evaluate all resource
 * caps and the request-bound artifact digest. */
export function verifyQepGroupedGradientPlanningArtifact(
  input: QepGroupedGradientPlanningArtifactRequest,
  claimed: QepGroupedGradientPlanningArtifactReport,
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
    throw new RangeError('Invalid QEP planning replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    coupling = verifyQepAnticommutingPauliSearch(r.couplingRequest, c.couplingProof);
  if (
    coupling.status !== 'verified-QEP-anticommutation-complete-census' ||
    coupling.certificate.minimumCostPauli === null ||
    coupling.certificate.minimumCost === null
  )
    return mismatch('fixed coupling replay withheld');
  const groupsRequest = {
      couplingRequest: r.couplingRequest,
      couplingProof: c.couplingProof,
      trainableTermIds: r.trainableTermIds,
      maximumSearchNodes: r.maximumSearchNodes,
    },
    groups = verifyQepQubitwiseMeasurementGroups(groupsRequest, c.groupsProof);
  if (!groups.certificate) return mismatch('product-basis group replay withheld');
  const budget = verifyQepGroupedGradientBudget(
    {
      groupsRequest,
      groupsProof: c.groupsProof,
      shotTemplate: r.shotTemplate,
      maximumComparisonsPerGroup: r.maximumComparisonsPerGroup,
      maximumTotalMeasuredCopies: r.maximumTotalMeasuredCopies,
      maximumTotalInteractionApplications: r.maximumTotalInteractionApplications,
    },
    c.budgetProof,
  );
  if (!budget.certificate) return mismatch('joint confidence budget replay withheld');
  const rejections = [
      ...(coupling.certificate.minimumCost > r.maximumFixedCouplingCost
        ? ['fixed-Pauli-coupling-cost']
        : []),
      ...(groups.certificate.minimumProductBasisGroups > r.maximumProductBasisGroups
        ? ['product-basis-group-count']
        : []),
      ...(!budget.certificate.admitted ? ['total-copy-or-interaction-cap'] : []),
    ],
    admitted = rejections.length === 0,
    artifactDigest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          coupling.certificate,
          groups.certificate,
          budget.certificate,
          rejections,
        ]),
      )
      .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-QEP-grouped-gradient-planning') ||
    !Object.is(p.scope, 'verified-finite-QEP-grouped-gradient-resource-planning') ||
    JSON.stringify([
      c.admitted,
      c.rejections,
      c.independentCouplingReplay,
      c.independentGroupsReplay,
      c.independentBudgetReplay,
      c.artifactDigest,
      c.actualGradientMeasured,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([admitted, rejections, coupling, groups, budget, artifactDigest, false, false])
  )
    return mismatch('grouped gradient cap or digest differs');
  return {
    status: 'verified-QEP-grouped-gradient-planning' as const,
    certificate: { admitted, rejections, artifactDigest, hardwareExecuted: false as const },
  };
}

import { createHash } from 'node:crypto';
import { certifyQepAnticommutingPauliSearch } from '../../research/qep-anticommuting-pauli-search.js';
import {
  verifyQepAnticommutingPauliSearch,
  type QepAnticommutingPauliReplayRequest,
} from '../../research/qep-anticommuting-pauli-search-replay.js';
import { certifyQepQubitwiseMeasurementGroups } from '../../research/qep-qubitwise-measurement-groups.js';
import { verifyQepQubitwiseMeasurementGroups } from '../../research/qep-qubitwise-measurement-groups-replay.js';
import {
  certifyQepGroupedGradientBudget,
  type QepGroupedGradientBudgetRequest,
} from '../../research/qep-grouped-gradient-budget.js';
import { verifyQepGroupedGradientBudget } from '../../research/qep-grouped-gradient-budget-replay.js';
export interface QepGroupedGradientPlanningArtifactRequest extends Omit<
  QepGroupedGradientBudgetRequest,
  'groupsRequest' | 'groupsProof'
> {
  readonly couplingRequest: QepAnticommutingPauliReplayRequest;
  readonly trainableTermIds: readonly string[];
  readonly maximumSearchNodes: number;
  readonly maximumFixedCouplingCost: number;
  readonly maximumProductBasisGroups: number;
}
/** One auditable finite planning artifact tying fixed Pauli
 * anticommutation, distinct product-basis circuits, simultaneous
 * uncertainty, copies and interaction resources to a declared request.
 * No device run, exact actual gradient or quantum speedup is inferred. */
export function compileQepGroupedGradientPlanningArtifact(
  input: QepGroupedGradientPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-QEP-grouped-gradient-resource-planning' as const;
  if (
    !Number.isSafeInteger(r.maximumFixedCouplingCost) ||
    r.maximumFixedCouplingCost < 0 ||
    !Number.isSafeInteger(r.maximumProductBasisGroups) ||
    r.maximumProductBasisGroups < 1 ||
    r.maximumProductBasisGroups > 20
  )
    throw new RangeError('Invalid QEP planning caps');
  const coupling = certifyQepAnticommutingPauliSearch(r.couplingRequest.model),
    couplingReplay = verifyQepAnticommutingPauliSearch(r.couplingRequest, coupling);
  if (
    couplingReplay.status !== 'verified-QEP-anticommutation-complete-census' ||
    couplingReplay.certificate.minimumCostPauli === null ||
    couplingReplay.certificate.minimumCost === null
  )
    return { status: 'QEP-planning-coupling-proof-withheld' as const, scope, certificate: null };
  const groupsRequest = {
      couplingRequest: r.couplingRequest,
      couplingProof: coupling,
      trainableTermIds: r.trainableTermIds,
      maximumSearchNodes: r.maximumSearchNodes,
    },
    groups = certifyQepQubitwiseMeasurementGroups(groupsRequest),
    groupsReplay = verifyQepQubitwiseMeasurementGroups(groupsRequest, groups);
  if (!groupsReplay.certificate)
    return { status: 'QEP-planning-measurement-proof-withheld' as const, scope, certificate: null };
  const budgetRequest = {
      groupsRequest,
      groupsProof: groups,
      shotTemplate: r.shotTemplate,
      maximumComparisonsPerGroup: r.maximumComparisonsPerGroup,
      maximumTotalMeasuredCopies: r.maximumTotalMeasuredCopies,
      maximumTotalInteractionApplications: r.maximumTotalInteractionApplications,
    },
    budget = certifyQepGroupedGradientBudget(budgetRequest),
    budgetReplay = verifyQepGroupedGradientBudget(budgetRequest, budget);
  if (!budgetReplay.certificate)
    return {
      status: 'QEP-planning-confidence-budget-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const rejections = [];
  if (couplingReplay.certificate.minimumCost > r.maximumFixedCouplingCost)
    rejections.push('fixed-Pauli-coupling-cost');
  if (groupsReplay.certificate.minimumProductBasisGroups > r.maximumProductBasisGroups)
    rejections.push('product-basis-group-count');
  if (!budgetReplay.certificate.admitted) rejections.push('total-copy-or-interaction-cap');
  const artifactDigest = createHash('sha256')
    .update(
      JSON.stringify([
        r,
        couplingReplay.certificate,
        groupsReplay.certificate,
        budgetReplay.certificate,
        rejections,
      ]),
    )
    .digest('hex');
  return {
    status: 'compiled-verified-QEP-grouped-gradient-planning' as const,
    scope,
    certificate: {
      admitted: rejections.length === 0,
      rejections,
      couplingProof: coupling,
      independentCouplingReplay: couplingReplay,
      groupsProof: groups,
      independentGroupsReplay: groupsReplay,
      budgetProof: budget,
      independentBudgetReplay: budgetReplay,
      artifactDigest,
      actualGradientMeasured: false as const,
      hardwareExecuted: false as const,
    },
  };
}

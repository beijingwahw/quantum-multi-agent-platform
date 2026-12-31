import { optimizeQepShotBudget, type QepShotBudgetRequest } from './qep-shot-budget.js';
import { verifyQepShotBudget } from './qep-shot-budget-replay.js';
import {
  verifyQepQubitwiseMeasurementGroups,
  type QepQubitwiseMeasurementGroupsReport,
} from './qep-qubitwise-measurement-groups-replay.js';
import type { QepQubitwiseMeasurementGroupsRequest } from './qep-qubitwise-measurement-groups.js';
export interface QepGroupedGradientBudgetRequest {
  readonly groupsRequest: QepQubitwiseMeasurementGroupsRequest;
  readonly groupsProof: QepQubitwiseMeasurementGroupsReport;
  readonly shotTemplate: Omit<QepShotBudgetRequest, 'parameterCount'>;
  readonly maximumComparisonsPerGroup: number;
  readonly maximumTotalMeasuredCopies: number;
  readonly maximumTotalInteractionApplications: number;
}
/** Allocate the declared simultaneous failure budget uniformly across
 * independently measured product-basis groups. Optimize unequal
 * endpoint costs within each group, then union-bound the full gradient
 * confidence and count all copies/interaction applications.
 * No global optimality over unequal group confidence allocations. */
export function certifyQepGroupedGradientBudget(input: QepGroupedGradientBudgetRequest) {
  const r = structuredClone(input),
    scope = 'finite-QEP-product-basis-grouped-gradient-budget' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumComparisonsPerGroup, 1, 50000000) ||
    !safe(r.maximumTotalMeasuredCopies, 1, 1000000000) ||
    !safe(r.maximumTotalInteractionApplications, 1, 1000000000)
  )
    throw new RangeError('Invalid grouped QEP resources');
  const v = verifyQepQubitwiseMeasurementGroups(r.groupsRequest, r.groupsProof);
  if (!v.certificate)
    return {
      status: 'QEP-grouped-gradient-measurement-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const groups = v.certificate.groups,
    k = BigInt(groups.length),
    delta = r.shotTemplate.confidenceFailure;
  if (
    !safe(delta.numerator, 1, 1000000) ||
    !safe(delta.denominator, 1, 1000000) ||
    delta.numerator >= delta.denominator
  )
    throw new RangeError('Invalid grouped confidence failure');
  function gcd(a: bigint, b: bigint) {
    while (b) [a, b] = [b, a % b];
    return a;
  }
  const numerator = BigInt(delta.numerator),
    denominator = BigInt(delta.denominator) * k,
    d = gcd(numerator, denominator),
    per = { numerator: Number(numerator / d), denominator: Number(denominator / d) };
  if (per.denominator > 1000000)
    return {
      status: 'QEP-grouped-confidence-ratio-cap-withheld' as const,
      scope,
      certificate: null,
    };
  let measured = 0,
    interactions = 0,
    cost = 0n,
    fn = 0n,
    fd = 1n;
  const rows = [];
  for (const g of groups) {
    const request = { ...r.shotTemplate, parameterCount: g.termIds.length, confidenceFailure: per },
      proof = optimizeQepShotBudget(request),
      replay = verifyQepShotBudget(
        { budget: request, maximumComparisons: r.maximumComparisonsPerGroup },
        proof,
      );
    if (
      proof.status !== 'certified-minimum-weighted-cost' ||
      replay.status !== 'verified-QEP-minimum-weighted-shot-cost'
    )
      return {
        status: 'QEP-grouped-endpoint-shot-proof-withheld' as const,
        scope,
        certificate: null,
      };
    measured += proof.totalMeasuredCopies;
    interactions += proof.interactionApplications;
    cost += BigInt(proof.weightedShotCost);
    const en = BigInt(proof.dyadicFailureUpper.numerator),
      ed = BigInt(proof.dyadicFailureUpper.denominator),
      nn = fn * ed + en * fd,
      dd = fd * ed,
      reduce = gcd(nn, dd);
    fn = nn / reduce;
    fd = dd / reduce;
    rows.push({
      productBasis: g.productBasis,
      termIds: g.termIds,
      perGroupConfidenceFailure: per,
      shotProof: proof,
      independentShotReplay: replay,
    });
  }
  if (fn * BigInt(delta.denominator) > fd * BigInt(delta.numerator))
    throw new Error('Grouped QEP union certificate invariant');
  const admitted =
    measured <= r.maximumTotalMeasuredCopies &&
    interactions <= r.maximumTotalInteractionApplications;
  return {
    status: 'certified-QEP-grouped-gradient-budget' as const,
    scope,
    certificate: {
      admitted,
      groups: rows,
      totalMeasuredCopies: measured,
      totalInteractionApplications: interactions,
      totalWeightedShotCost: cost.toString(),
      jointFailureUpper: { numerator: fn.toString(), denominator: fd.toString() },
      independentGroupsReplay: v,
      uniformConfidenceSplit: true as const,
      globalUnequalConfidenceAllocationOptimalityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}

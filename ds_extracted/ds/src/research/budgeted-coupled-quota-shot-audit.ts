import {
  evaluateBudgetedAssignmentShotSolution,
  type AssignmentSolutionCostProfile,
} from './assignment-shot-solution.js';
import type { BudgetedAssignmentQaoaReport } from './budgeted-assignment-qaoa.js';
import type { CoupledColoredAssignmentQuotaRequest } from './coupled-colored-assignment-quota.js';
import {
  auditCoupledQuotaShots,
  certifyCoupledQuotaShotTarget,
} from './coupled-quota-shot-audit.js';

/** Apply declared quota evidence to the actual, independently reproducible
 * reserved final simulator histogram. Reuse existing hard-welfare provenance,
 * budget records, cost accounting and deterministic replay without relaxing
 * any of its checks. Quotas do not alter the trained circuit objective. */
export function auditBudgetedCoupledQuotaShots(
  request: CoupledColoredAssignmentQuotaRequest,
  report: BudgetedAssignmentQaoaReport,
  cost: AssignmentSolutionCostProfile,
) {
  // Use separate snapshots for a single coherent model and artifact throughout
  // both audits. The caller may not replace the histogram between validations.
  const r = structuredClone(request),
    observed = structuredClone(report),
    profile = structuredClone(cost);
  const baseline = evaluateBudgetedAssignmentShotSolution(
    {
      problem: r.problem,
      approximationNumerator: 1,
      approximationDenominator: 1,
    },
    observed,
    profile,
  );
  const target = certifyCoupledQuotaShotTarget(r);
  if (observed.finalValidationExecutionId === null)
    throw new Error('Verified QAOA final source must retain execution identifier');
  const quota = auditCoupledQuotaShots(r, {
    targetDigest: target.targetDigest,
    executionId: observed.finalValidationExecutionId,
    evidenceOrigin: 'simulated',
    outcomes: observed.observedFinalHistogram,
  });
  if (
    quota.shots !== baseline.shots ||
    quota.hardFeasibleShots !== baseline.feasibleShots ||
    quota.executionId !== baseline.executionId
  )
    throw new Error('Coupled quota audit disagrees with verified held-out source population');
  return {
    hardWelfare: baseline,
    quota,
    sourceCircuitDigest: observed.circuitProvenance.circuitDigest,
    scope:
      'replayed-budgeted-simulator-final-population-not-quota-trained-circuit-or-hardware' as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}

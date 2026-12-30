import { isDeepStrictEqual } from 'node:util';
import {
  optimizeCertifiedQuotaIsingBudgeted,
  type BudgetedCertifiedQuotaIsingRequest,
} from './budgeted-certified-quota-ising.js';
import {
  optimizeAssignmentQaoaBudgeted,
  replayBudgetedFinalHistogram,
  budgetedFinalValidationDigest,
} from './budgeted-assignment-qaoa.js';
import {
  auditCoupledQuotaShots,
  certifyCoupledQuotaShotTarget,
} from './coupled-quota-shot-audit.js';

export interface BudgetedQuotaQaoaAblationRequest extends BudgetedCertifiedQuotaIsingRequest {
  readonly baselineMaxSimulatorWork: number;
}

/** Compare two actual same-instance simulated circuits at matched declared
 * angle layout, initialization, optimizer and shot budgets. Report semantic
 * quota hits on original coordinates for both; retain slack consistency
 * separately instead of silently repairing/postselecting expanded samples. */
export async function compareBudgetedQuotaQaoaAblation(input: BudgetedQuotaQaoaAblationRequest) {
  const { optimizer, ...manifest } = input,
    r = structuredClone(manifest);
  const { signal, ...raw } = optimizer,
    cfg = structuredClone(raw);
  const scope =
    'matched-same-instance-simulator-constraint-objective-ablation-not-hardware-or-advantage' as const;
  if (!Number.isSafeInteger(r.layers) || r.layers < 1 || r.layers > 16)
    throw new RangeError('Invalid bounded ablation layers');
  const expectedBounds = Array.from({ length: 2 * r.layers }, (_, i) =>
    i < r.layers ? { min: -Math.PI, max: Math.PI } : { min: -Math.PI / 2, max: Math.PI / 2 },
  );
  if (
    !isDeepStrictEqual(cfg.bounds, expectedBounds) ||
    cfg.initial.length !== 2 * r.layers ||
    !Number.isFinite(r.problem.penaltyOneHot) ||
    r.problem.penaltyOneHot <= 0 ||
    !Number.isFinite(r.problem.penaltyCapacity) ||
    r.problem.penaltyCapacity <= 0 ||
    !Number.isSafeInteger(r.baselineMaxSimulatorWork) ||
    r.baselineMaxSimulatorWork < 1 ||
    r.baselineMaxSimulatorWork > 20000000
  )
    throw new RangeError(
      'Ablation requires matched layer bounds, initial angles and explicitly positive baseline penalties',
    );
  const expanded = await optimizeCertifiedQuotaIsingBudgeted({
    ...r,
    optimizer: { ...cfg, ...(signal === undefined ? {} : { signal }) },
  });
  if (expanded.status !== 'complete' || expanded.finalEvidence === null)
    return { status: 'expanded-unproved' as const, scope, reason: expanded.status, evidence: null };
  const { initial, bounds: _bounds, ...options } = cfg;
  const baseline = await optimizeAssignmentQaoaBudgeted(r.problem, {
    ...options,
    ...(signal === undefined ? {} : { signal }),
    layers: r.layers,
    angleMode: 'layer',
    initialAngles: initial,
    maxSimulatorWork: r.baselineMaxSimulatorWork,
  });
  if (
    !baseline.finalValidationComplete ||
    baseline.optimizer.status !== 'complete' ||
    baseline.finalValidationExecutionId === null
  )
    return {
      status: 'baseline-unproved' as const,
      scope,
      reason: baseline.optimizer.status,
      evidence: null,
    };
  if (
    baseline.optimizer.actualEvaluations !== expanded.optimizer.actualEvaluations ||
    baseline.optimizer.chargedShots !== expanded.optimizer.chargedShots ||
    baseline.observedFinalShots !== expanded.finalEvidence.shots
  )
    throw new Error('Matched quota ablation shot/evaluation populations disagree');
  const replay = replayBudgetedFinalHistogram(
    r.problem,
    baseline.circuitProvenance,
    baseline.angles,
    baseline.optimizer.records,
  );
  if (
    !isDeepStrictEqual(replay, baseline.observedFinalHistogram) ||
    budgetedFinalValidationDigest(
      baseline.circuitProvenance.circuitDigest,
      baseline.optimizer,
      replay,
    ) !== baseline.finalValidationExecutionId
  )
    throw new Error('Baseline final quota ablation deterministic replay mismatch');
  const target = certifyCoupledQuotaShotTarget(r),
    baseVariables = r.problem.taskIds.length * r.problem.agentIds.length;
  const baselineAudit = auditCoupledQuotaShots(r, {
    targetDigest: target.targetDigest,
    evidenceOrigin: 'simulated',
    executionId: baseline.finalValidationExecutionId,
    outcomes: replay,
  });
  const projected = new Map<string, number>();
  for (const row of expanded.finalEvidence.outcomes) {
    const bits = row.bits.slice(0, baseVariables);
    projected.set(bits, (projected.get(bits) ?? 0) + row.count);
  }
  const expandedAudit = auditCoupledQuotaShots(r, {
    targetDigest: target.targetDigest,
    evidenceOrigin: 'simulated',
    executionId: expanded.finalEvidence.executionId,
    outcomes: [...projected]
      .sort(([x], [y]) => x.localeCompare(y))
      .map(([bits, count]) => ({ bits, count })),
  });
  if (
    baselineAudit.hardFeasibleShots !== baseline.observedFeasibleShots ||
    expandedAudit.hardFeasibleShots !== expanded.finalEvidence.hardFeasibleShots ||
    expandedAudit.strictQuotaShots !== expanded.finalEvidence.strictQuotaShots ||
    expandedAudit.exactOptimalShots < expanded.finalEvidence.encodedExactOptimalShots
  )
    throw new Error('Matched quota ablation semantic projection disagrees with source reports');
  return {
    status: 'complete' as const,
    scope,
    evidence: {
      matchedEvaluations: baseline.optimizer.actualEvaluations,
      matchedChargedShots: baseline.optimizer.chargedShots,
      matchedHeldOutShots: baseline.observedFinalShots,
      baselineVariables: baseVariables,
      expandedVariables: expanded.finalEvidence.variables,
      baseline: baselineAudit,
      expanded: expandedAudit,
      expandedSlackConsistentShots: expanded.finalEvidence.slackConsistentShots,
      expandedEncodedExactOptimalShots: expanded.finalEvidence.encodedExactOptimalShots,
      observedExactQuotaOptimumShotDifference:
        expandedAudit.exactOptimalShots - baselineAudit.exactOptimalShots,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}

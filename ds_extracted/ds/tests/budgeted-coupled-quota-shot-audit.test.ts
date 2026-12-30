import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeAssignmentQaoaBudgeted,
  type BudgetedAssignmentQaoaRequest,
} from '../src/research/budgeted-assignment-qaoa.js';
import { auditBudgetedCoupledQuotaShots } from '../src/research/budgeted-coupled-quota-shot-audit.js';
import type { AssignmentSolutionCostProfile } from '../src/research/assignment-shot-solution.js';
import type { CoupledColoredAssignmentQuotaRequest } from '../src/research/coupled-colored-assignment-quota.js';
const p = {
  taskIds: ['t'],
  agentIds: ['a', 'b', 'c'],
  weights: [[2, 3, 1]],
  ineligible: [[true, false, false]],
  couplings: new Map<number, number>(),
  penaltyOneHot: 5,
  penaltyCapacity: 5,
};
const q: BudgetedAssignmentQaoaRequest = {
  method: 'adam-spsa',
  layers: 1,
  angleMode: 'multi',
  maxEvaluations: 12,
  maxShots: 1536,
  shotsPerEvaluation: 128,
  validationPairs: 1,
  seed: 4,
  learningRate: 0.02,
  probeRadius: 0.15,
};
const request: CoupledColoredAssignmentQuotaRequest = {
  problem: p,
  quotas: [{ color: 'reserve', minimumUnits: 1 }],
  labels: [[null, null, { color: 'reserve', units: 1 }]],
  objective: 'strict-quotas',
  maxNodes: 100,
  maxWork: 1000,
};
const cost: AssignmentSolutionCostProfile = {
  origin: 'simulated',
  classicalPreparationMs: 0,
  compilationMs: 0,
  trainingMs: 10,
  validationMs: 2,
  trainingEvaluations: 10,
  trainingShots: 1280,
  validationShots: 256,
  perShotQuantumMs: 0.1,
  perBatchOverheadMs: 0,
  perBatchQueueMs: 0,
  maxShotsPerBatch: 100,
};
test('actual budgeted QAOA final simulator population supports distinct exact quota and hard welfare evidence', async () => {
  const source = await optimizeAssignmentQaoaBudgeted(p, q);
  const result = auditBudgetedCoupledQuotaShots(request, source, cost);
  assert.equal(result.quota.shots, source.observedFinalShots);
  assert.equal(result.quota.hardFeasibleShots, source.observedFeasibleShots);
  assert.equal(
    result.quota.exactOptimalShots,
    source.observedFinalHistogram.find((x) => x.bits === '001')?.count ?? 0,
  );
  assert.equal(
    result.hardWelfare.successShots,
    source.observedFinalHistogram.find((x) => x.bits === '010')?.count ?? 0,
  );
  assert.equal(result.sourceCircuitDigest, source.circuitProvenance.circuitDigest);
  assert.equal(result.quantumAdvantageClaimAllowed, false);
  assert.throws(
    () => auditBudgetedCoupledQuotaShots(request, { ...source, observedFeasibleShots: 0 }, cost),
    /disagrees/,
  );
  assert.throws(
    () => auditBudgetedCoupledQuotaShots(request, source, { ...cost, validationShots: 1 }),
    /disagrees/,
  );
  assert.throws(
    () =>
      auditBudgetedCoupledQuotaShots(
        { ...request, quotas: [{ color: 'reserve', minimumUnits: 2 }] },
        source,
        cost,
      ),
    /unproved/,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareBudgetedQuotaQaoaAblation,
  type BudgetedQuotaQaoaAblationRequest,
} from '../src/research/budgeted-quota-qaoa-ablation.js';
const r: BudgetedQuotaQaoaAblationRequest = {
  problem: {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[5, 1]],
    ineligible: [[false, false]],
    couplings: new Map<number, number>(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  },
  labels: [[null, { color: 'reserve', units: 2 }]],
  quotas: [{ color: 'reserve', minimumUnits: 1 }],
  objective: 'strict-quotas',
  maxNodes: 100,
  maxWork: 1000,
  maxVariables: 16,
  maxCompileWork: 10000,
  layers: 1,
  maxTotalSimulatorWork: 100000,
  baselineMaxSimulatorWork: 100000,
  optimizer: {
    method: 'adam-spsa',
    initial: [0.3, 0.6],
    bounds: [
      { min: -Math.PI, max: Math.PI },
      { min: -Math.PI / 2, max: Math.PI / 2 },
    ],
    maxEvaluations: 6,
    maxShots: 192,
    shotsPerEvaluation: 32,
    validationPairs: 1,
    seed: 42,
    learningRate: 0.03,
    probeRadius: 0.1,
  },
};
test('same-instance hard-only and expanded strict quota QAOA ablation uses equal charged populations and no repaired shots', async () => {
  const e = await compareBudgetedQuotaQaoaAblation(r);
  assert.equal(e.status, 'complete');
  assert.ok(e.evidence);
  assert.equal(e.evidence.matchedEvaluations, 6);
  assert.equal(e.evidence.matchedChargedShots, 192);
  assert.equal(e.evidence.matchedHeldOutShots, 32);
  assert.equal(e.evidence.baselineVariables, 2);
  assert.equal(e.evidence.expandedVariables, 3);
  assert.equal(e.evidence.expanded.shots, e.evidence.baseline.shots);
  assert.ok(e.evidence.expanded.exactOptimalShots >= e.evidence.expandedEncodedExactOptimalShots);
  assert.equal(
    e.evidence.observedExactQuotaOptimumShotDifference,
    e.evidence.expanded.exactOptimalShots - e.evidence.baseline.exactOptimalShots,
  );
  assert.equal(e.evidence.quantumAdvantageClaimAllowed, false);
  await assert.rejects(
    () =>
      compareBudgetedQuotaQaoaAblation({
        ...r,
        optimizer: {
          ...r.optimizer,
          bounds: [
            { min: -3, max: 3 },
            { min: -3, max: 3 },
          ],
        },
      }),
    /matched layer bounds/,
  );
});

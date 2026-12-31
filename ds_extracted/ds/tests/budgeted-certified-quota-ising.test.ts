import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeCertifiedQuotaIsingBudgeted,
  type BudgetedCertifiedQuotaIsingRequest,
} from '../src/research/budgeted-certified-quota-ising.js';
const r: BudgetedCertifiedQuotaIsingRequest = {
  problem: {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[5, 1]],
    ineligible: [[false, false]],
    couplings: new Map<number, number>(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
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
  optimizer: {
    method: 'adam-spsa',
    initial: [0.3, 0.6],
    bounds: [
      { min: -3, max: 3 },
      { min: -3, max: 3 },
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
test('budgeted expanded-slack QAOA charges every evaluation and retains only fresh held-out raw shots', async () => {
  const first = await optimizeCertifiedQuotaIsingBudgeted(r),
    second = await optimizeCertifiedQuotaIsingBudgeted(r);
  assert.equal(first.status, 'complete');
  assert.deepEqual(first, second);
  assert.equal(first.optimizer?.chargedShots, 192);
  assert.equal(first.optimizer?.actualEvaluations, 6);
  const e = first.finalEvidence;
  assert.ok(e);
  assert.equal(e.shots, 32);
  assert.equal(
    e.outcomes.reduce((s, x) => s + x.count, 0),
    32,
  );
  assert.equal(e.encodedExactOptimalShots, e.outcomes.find((x) => x.bits === '011')?.count ?? 0);
  assert.equal(e.quantumAdvantageClaimAllowed, false);
  assert.equal(
    (await optimizeCertifiedQuotaIsingBudgeted({ ...r, maxTotalSimulatorWork: 1 })).status,
    'simulation-work-budget-exhausted',
  );
  const abort = new AbortController();
  abort.abort();
  assert.equal(
    (
      await optimizeCertifiedQuotaIsingBudgeted({
        ...r,
        optimizer: { ...r.optimizer, signal: abort.signal },
      })
    ).status,
    'aborted',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeCertifiedQuotaIsingBudgeted,
  type BudgetedCertifiedQuotaIsingRequest,
} from '../src/research/budgeted-certified-quota-ising.js';
import { verifyBudgetedQuotaIsingReplay } from '../src/research/budgeted-quota-ising-replay.js';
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
test('full seeded quota simulator replay detects final and optimizer ledger tampering and respects separate work cap', async () => {
  const claimed = await optimizeCertifiedQuotaIsingBudgeted(r);
  assert.equal(claimed.status, 'complete');
  assert.ok(claimed.finalEvidence && claimed.optimizer);
  const verified = await verifyBudgetedQuotaIsingReplay(r, claimed, 100000);
  assert.equal(verified.status, 'verified');
  assert.equal(verified.evidence?.evaluationsReplayed, 6);
  assert.equal(verified.evidence?.shotsReplayed, 192);
  assert.equal(verified.evidence?.finalShotsReplayed, 32);
  const forged = {
    ...claimed,
    finalEvidence: {
      ...claimed.finalEvidence,
      strictQuotaShots: claimed.finalEvidence.strictQuotaShots + 1,
    },
  };
  const report = await verifyBudgetedQuotaIsingReplay(r, forged, 100000);
  assert.equal(report.status, 'artifact-mismatch');
  assert.equal(
    (
      await verifyBudgetedQuotaIsingReplay(
        r,
        { ...claimed, optimizer: { ...claimed.optimizer, chargedShots: 191 } },
        100000,
      )
    ).status,
    'artifact-mismatch',
  );
  assert.equal((await verifyBudgetedQuotaIsingReplay(r, claimed, 1)).status, 'replay-withheld');
});

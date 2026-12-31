import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeQepShotBudget } from '../src/research/qep-shot-budget.js';
import { verifyQepShotBudget } from '../src/research/qep-shot-budget-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent monotone shot search verifies asymmetric minimum weighted cost and rejects forged count', () => {
  const budget = {
      parameterCount: 2,
      probeHalfWidth: f(1),
      gradientTolerance: f(1, 2),
      confidenceFailure: f(1, 4),
      outputGain: f(1),
      plusShotCost: 2,
      minusShotCost: 1,
      maxShotsPerEndpoint: 50,
      rounds: 2,
    },
    r = { budget, maximumComparisons: 10000 },
    p = optimizeQepShotBudget(budget);
  assert.equal(verifyQepShotBudget(r, p).status, 'verified-QEP-minimum-weighted-shot-cost');
  if (p.status !== 'certified-minimum-weighted-cost')
    throw new Error('Expected feasible shot plan');
  assert.equal(
    verifyQepShotBudget(r, { ...p, plusShots: p.plusShots - 1 }).status,
    'proof-mismatch',
  );
});

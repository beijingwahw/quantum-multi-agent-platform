import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeFixedIntervalGlobalCapacityGuardedOrder } from '../src/research/fixed-interval-global-capacity-guarded-order-search.js';
import { certifyFixedIntervalGlobalCapacityGuardedSweep } from '../src/research/fixed-interval-global-capacity-guarded-sweep.js';
const r = {
  resources: ['0', '1', '2'],
  tasks: Array.from({ length: 3 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 2,
    eligible: [{ resource: String(i), value: i + 1 }],
  })),
  maxConcurrent: 2,
  maxPairChecks: 1000,
  maxConflicts: 1000,
  maxExpandedVariables: 20,
  maxExpandedTerms: 1000,
  maxBuildWork: 10000,
  maxBaseReplayWork: 1000,
  maxPolynomialReplayWork: 1000,
  maxStates: 1000,
  maxTransitions: 1000,
  order: [0, 1, 2],
  maxSweepWork: 100000,
  maxOrderNodes: 1000,
  maxOrderWork: 10000,
};
test('higher-order guard exact branch bound finds best permutation and matches independent full order census', () => {
  const p = optimizeFixedIntervalGlobalCapacityGuardedOrder(r);
  assert.equal(p.status, 'certified-optimal-order');
  assert.equal(p.certificate?.baselineProbabilityNumerator, '1');
  assert.equal(p.certificate?.selectedProbabilityNumerator, '2');
  let best = 0n;
  for (const order of [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ]) {
    const x = BigInt(
      certifyFixedIntervalGlobalCapacityGuardedSweep({ ...r, order }).certificate!
        .optimalProbabilityNumerator,
    );
    if (x > best) best = x;
  }
  assert.equal(p.certificate?.selectedProbabilityNumerator, best.toString());
  assert.equal(
    optimizeFixedIntervalGlobalCapacityGuardedOrder({ ...r, maxOrderNodes: 1 }).status,
    'order-search-budget-exhausted',
  );
});

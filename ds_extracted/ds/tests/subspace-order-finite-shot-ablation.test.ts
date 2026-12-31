import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateSubspaceOrderFiniteShotAblation,
  type SubspaceOrderFiniteShotAblationRequest,
} from '../src/research/subspace-order-finite-shot-ablation.js';
const r: SubspaceOrderFiniteShotAblationRequest = {
  problem: {
    taskIds: ['x', 'y'],
    agentIds: ['a', 'b', 'c'],
    weights: [
      [1, 3, 0],
      [6, 0, 4],
    ],
    ineligible: [
      [false, false, true],
      [false, true, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  },
  buildOptions: { mixerHamiltonian: 'laplacian' },
  dimensionCap: 16,
  initialBasisIndex: 0,
  requiredGroups: [0, 1],
  layers: 1,
  maxWork: 100000,
  maxStates: 1000,
  maxTransitions: 1000,
  baselineLayerGroups: [[1, 0]],
  angles: [
    {
      gamma: 0.3,
      groupBetas: [
        { group: 0, beta: 0.7 },
        { group: 1, beta: 0.7 },
      ],
    },
  ],
  shotsPerOrder: 256,
  baselineSeed: 42,
  selectedSeed: 177,
  maxRandomWords: 100000,
};
test('complete finite shots from both actual ideal basis-seeded order distributions preserve the structural impossibility', () => {
  const e = simulateSubspaceOrderFiniteShotAblation(r);
  assert.equal(e.status, 'simulated-complete-shot-populations');
  assert.ok(e.evidence);
  assert.equal(e.evidence.baseline.optimalSuccesses, 0);
  assert.ok(e.evidence.selected.optimalSuccesses > 0);
  for (const row of [e.evidence.baseline, e.evidence.selected])
    assert.equal(
      row.counts.reduce((s, x) => s + x.count, 0),
      256,
    );
  assert.deepEqual(simulateSubspaceOrderFiniteShotAblation(r), e);
  assert.equal(
    simulateSubspaceOrderFiniteShotAblation({ ...r, maxRandomWords: 1 }).status,
    'sampling-budget-exhausted',
  );
});

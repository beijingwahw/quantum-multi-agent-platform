import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateSubspaceAngleGridHeldoutShots,
  type SubspaceAngleGridHeldoutShotsRequest,
} from '../src/research/subspace-angle-grid-heldout-shots.js';
const r: SubspaceAngleGridHeldoutShotsRequest = {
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
  maxEvaluationsPerOrder: 2,
  candidates: [
    {
      id: 'zero',
      angles: [
        {
          gamma: 0.3,
          groupBetas: [
            { group: 0, beta: 0 },
            { group: 1, beta: 0 },
          ],
        },
      ],
    },
    {
      id: 'nonzero',
      angles: [
        {
          gamma: 0.3,
          groupBetas: [
            { group: 0, beta: 0.7 },
            { group: 1, beta: 0.7 },
          ],
        },
      ],
    },
  ],
  heldoutShotsPerOrder: 256,
  baselineHeldoutSeed: 42,
  selectedHeldoutSeed: 177,
  maxHeldoutRandomWords: 100000,
};
test('matched complete numerical training is frozen before independent complete heldout shot populations', () => {
  const e = simulateSubspaceAngleGridHeldoutShots(r);
  assert.equal(e.status, 'complete-frozen-heldout-simulated-shots');
  assert.ok(e.evidence);
  assert.equal(e.evidence.trainingEvaluationsPerOrder, 2);
  assert.equal(e.evidence.baseline.optimalSuccesses, 0);
  assert.ok(e.evidence.selected.optimalSuccesses > 0);
  assert.equal(e.evidence.selectedAngleCandidate, 'nonzero');
  assert.deepEqual(simulateSubspaceAngleGridHeldoutShots(r), e);
  assert.equal(
    simulateSubspaceAngleGridHeldoutShots({ ...r, maxHeldoutRandomWords: 1 }).status,
    'heldout-sampling-budget-exhausted',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareSubspaceMatchedOrderAngleGrid,
  type SubspaceMatchedOrderAngleGridRequest,
} from '../src/research/subspace-matched-order-angle-grid.js';
const r: SubspaceMatchedOrderAngleGridRequest = {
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
};
test('matched orders separately select from identical finite angle menu with equal actual evaluation counts', () => {
  const e = compareSubspaceMatchedOrderAngleGrid(r);
  assert.equal(e.status, 'matched-finite-angle-menu-trained');
  assert.ok(e.evidence);
  assert.equal(e.evidence.baseline.evaluations, 2);
  assert.equal(e.evidence.selected.evaluations, 2);
  assert.equal(e.evidence.baseline.selected.simulation.globalOptimalMass, 0);
  assert.ok(e.evidence.selected.selected.simulation.globalOptimalMass > 0);
  assert.throws(
    () => compareSubspaceMatchedOrderAngleGrid({ ...r, maxEvaluationsPerOrder: 1 }),
    /population/,
  );
});

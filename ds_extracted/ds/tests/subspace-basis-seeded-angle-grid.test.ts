import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectSubspaceBasisSeededAngleGrid,
  type SubspaceBasisSeededAngleGridRequest,
} from '../src/research/subspace-basis-seeded-angle-grid.js';
const r: SubspaceBasisSeededAngleGridRequest = {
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
  layerGroups: [[0, 1]],
  maxWork: 100000,
  maxEvaluations: 2,
  candidates: [
    { id: 'zero', gamma: [0.3], beta: [[0, 0]] },
    { id: 'nonzero', gamma: [0.3], beta: [[0.7, 0.7]] },
  ],
};
test('complete finite angle menu selects actual numerical energy rather than structural energy ceiling', () => {
  const e = selectSubspaceBasisSeededAngleGrid(r);
  assert.equal(e.status, 'selected-complete-finite-angle-grid');
  assert.equal(e.certificate?.selected.id, 'nonzero');
  assert.equal(e.certificate?.evaluations, 2);
  assert.ok((e.certificate?.selected.simulation.globalOptimalMass ?? 0) > 0);
  assert.equal(
    selectSubspaceBasisSeededAngleGrid({ ...r, maxEvaluations: 1 }).status,
    'evaluation-budget-exhausted',
  );
});

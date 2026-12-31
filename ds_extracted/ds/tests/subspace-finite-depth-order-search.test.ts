import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeSubspaceFiniteDepthOrder,
  type SubspaceFiniteDepthOrderSearchRequest,
} from '../src/research/subspace-finite-depth-order-search.js';
const r: SubspaceFiniteDepthOrderSearchRequest = {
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
  initialBasisIndices: [0],
  requiredGroups: [0, 1],
  layers: 1,
  maxWork: 100000,
  maxStates: 1000,
  maxTransitions: 1000,
};
test('exact within-layer fiber order search chooses global-optimum-accessible support and rejects incomplete search', () => {
  const e = optimizeSubspaceFiniteDepthOrder(r);
  assert.equal(e.status, 'certified-optimal-structural-order');
  assert.deepEqual(e.certificate?.selectedLayerGroups, [[0, 1]]);
  assert.deepEqual(e.certificate?.reachableBasisIndices, [0, 1, 2]);
  assert.deepEqual(e.certificate?.final.normalizedReachableQuality, {
    numerator: '1',
    denominator: '1',
  });
  assert.equal(e.certificate?.completedSupportStates, 2);
  assert.equal(
    optimizeSubspaceFiniteDepthOrder({ ...r, maxStates: 1 }).status,
    'state-budget-exhausted',
  );
  assert.equal(
    optimizeSubspaceFiniteDepthOrder({ ...r, maxTransitions: 1 }).status,
    'transition-budget-exhausted',
  );
});

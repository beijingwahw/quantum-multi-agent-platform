import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeSubspaceBudgetedFiberSequence,
  type SubspaceBudgetedFiberSequenceRequest,
} from '../src/research/subspace-budgeted-fiber-sequence.js';
const r: SubspaceBudgetedFiberSequenceRequest = {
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
  groupCosts: [
    { group: 0, declaredCost: 2 },
    { group: 1, declaredCost: 1 },
  ],
  maximumGroupApplications: 2,
  maximumDeclaredCost: 3,
  maxWork: 100000,
  maxStates: 1000,
  maxTransitions: 1000,
};
test('exact cost-bounded structural fiber sequence distinguishes feasible quality from full objective access', () => {
  const e = optimizeSubspaceBudgetedFiberSequence(r);
  assert.equal(e.status, 'certified-optimal-structural-sequence');
  assert.deepEqual(e.certificate?.selectedGroupSequence, [0, 1]);
  assert.equal(e.certificate?.declaredCost, 3);
  assert.equal(e.certificate?.structural.globalOptimumStructurallyAccessible, true);
  const limited = optimizeSubspaceBudgetedFiberSequence({ ...r, maximumDeclaredCost: 2 });
  assert.deepEqual(limited.certificate?.selectedGroupSequence, [0]);
  assert.deepEqual(limited.certificate?.structural.final.normalizedReachableQuality, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(
    optimizeSubspaceBudgetedFiberSequence({ ...r, maximumDeclaredCost: 0 }).certificate
      ?.selectedGroupSequence,
    [],
  );
  assert.equal(
    optimizeSubspaceBudgetedFiberSequence({ ...r, maxTransitions: 1 }).status,
    'transition-budget-exhausted',
  );
});

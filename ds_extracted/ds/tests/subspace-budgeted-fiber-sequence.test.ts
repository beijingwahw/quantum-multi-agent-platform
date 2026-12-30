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

test('optional cross-depth support dominance preserves exact quality and cost while pruning repeated groups', () => {
  const base = { ...r, maximumGroupApplications: 6, maximumDeclaredCost: 10 };
  const exhaustive = optimizeSubspaceBudgetedFiberSequence(base);
  const pruned = optimizeSubspaceBudgetedFiberSequence({ ...base, maxDominanceComparisons: 1000 });
  assert.equal(pruned.status, 'certified-optimal-structural-sequence');
  assert.equal(
    pruned.certificate?.structural.final.bestEnergyUnits,
    exhaustive.certificate?.structural.final.bestEnergyUnits,
  );
  assert.equal(pruned.certificate?.declaredCost, exhaustive.certificate?.declaredCost);
  assert.deepEqual(
    pruned.certificate?.structural.reachableBasisIndices,
    exhaustive.certificate?.structural.reachableBasisIndices,
  );
  assert.ok((pruned.certificate?.dominancePruned ?? 0) > 0);
  assert.ok((pruned.certificate?.states ?? 0) < (exhaustive.certificate?.states ?? 0));
  const limited = optimizeSubspaceBudgetedFiberSequence({ ...base, maxDominanceComparisons: 1 });
  assert.equal(
    limited.certificate?.structural.final.bestEnergyUnits,
    exhaustive.certificate?.structural.final.bestEnergyUnits,
  );
});

test('complete finite structural cost-energy Pareto frontier excludes no-improvement expense', () => {
  const e = optimizeSubspaceBudgetedFiberSequence({
    ...r,
    maximumGroupApplications: 4,
    maximumDeclaredCost: 6,
    maxDominanceComparisons: 1000,
  });
  assert.equal(e.status, 'certified-optimal-structural-sequence');
  assert.deepEqual(
    e.certificate?.costQualityFrontier.map((row) => row.declaredCost),
    [0, 2, 3],
  );
  assert.deepEqual(
    e.certificate?.costQualityFrontier.map((row) => row.groupSequence),
    [[], [0], [0, 1]],
  );
});

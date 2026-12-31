import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchSubspaceStructuralTargetCost } from '../src/research/subspace-structural-target-cost-search.js';
import {
  selectSubspaceMinimumStructuralQualityCost,
  type SubspaceMinimumStructuralQualityCostRequest,
} from '../src/research/subspace-minimum-structural-quality-cost.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceMinimumStructuralQualityCostRequest = {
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
  maximumGroupApplications: 6,
  maximumDeclaredCost: 10,
  maxWork: 100000,
  maxStates: 1000,
  maxTransitions: 1000,
  minimumNormalizedReachableQuality: f(1, 2),
};
test('target-directed positive-cost support search independently agrees with complete structural Pareto replay', () => {
  for (const target of [f(0, 1), f(1, 2), f(1, 1)]) {
    const req = { ...r, minimumNormalizedReachableQuality: target };
    const e = searchSubspaceStructuralTargetCost(req),
      whole = selectSubspaceMinimumStructuralQualityCost(req);
    assert.equal(e.status, 'certified-minimum-target-cost');
    assert.equal(e.certificate?.declaredCost, whole.certificate?.selected?.declaredCost);
  }
  assert.equal(
    searchSubspaceStructuralTargetCost({
      ...r,
      minimumNormalizedReachableQuality: f(1, 1),
      maximumDeclaredCost: 2,
    }).status,
    'no-target-within-declared-bounds',
  );
  assert.equal(
    searchSubspaceStructuralTargetCost({ ...r, maxStates: 1 }).status,
    'state-budget-exhausted',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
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
  maximumGroupApplications: 4,
  maximumDeclaredCost: 6,
  maxWork: 100000,
  maxStates: 1000,
  maxTransitions: 1000,
  maxDominanceComparisons: 1000,
  minimumNormalizedReachableQuality: f(1, 2),
};
test('exact structural quality frontier selects the first proof-bearing minimum declared budget', () => {
  const e = selectSubspaceMinimumStructuralQualityCost(r);
  assert.equal(e.status, 'certified-minimum-declared-cost');
  assert.equal(e.certificate?.selected?.declaredCost, 2);
  assert.deepEqual(e.certificate?.selected?.groupSequence, [0]);
  assert.equal(
    selectSubspaceMinimumStructuralQualityCost({ ...r, minimumNormalizedReachableQuality: f(1, 1) })
      .certificate?.selected?.declaredCost,
    3,
  );
  assert.equal(
    selectSubspaceMinimumStructuralQualityCost({
      ...r,
      maximumDeclaredCost: 2,
      minimumNormalizedReachableQuality: f(1, 1),
    }).status,
    'no-declared-cost-achieves-target',
  );
  assert.equal(
    selectSubspaceMinimumStructuralQualityCost({ ...r, minimumNormalizedReachableQuality: f(0, 1) })
      .certificate?.selected?.declaredCost,
    0,
  );
});

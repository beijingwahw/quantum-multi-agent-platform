import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceFiniteDepthAccessibility,
  type SubspaceFiniteDepthAccessibilityRequest,
} from '../src/research/subspace-finite-depth-accessibility.js';
import { buildSubspaceModel, SubspaceState } from '../src/core/subspace-optimizer.js';
const r: SubspaceFiniteDepthAccessibilityRequest = {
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
  layerGroups: [[1, 0]],
  maxWork: 100000,
};
test('ordered canonical feasible fiber support outer bound distinguishes reverse schedule from connected global graph', () => {
  const e = certifySubspaceFiniteDepthAccessibility(r);
  assert.equal(e.status, 'certified-support-outer-bound');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.reachableBasisIndices, [0, 2]);
  assert.deepEqual(e.certificate.final.normalizedReachableQuality, {
    numerator: '1',
    denominator: '2',
  });
  assert.equal(e.certificate.globalOptimumStructurallyAccessible, false);
  const f = certifySubspaceFiniteDepthAccessibility({ ...r, layerGroups: [[0, 1]] });
  assert.deepEqual(f.certificate?.reachableBasisIndices, [0, 1, 2]);
  assert.equal(f.certificate?.globalOptimumStructurallyAccessible, true);
  const m = buildSubspaceModel(r.problem, {
    mixerHamiltonian: 'laplacian',
    objectivePrecision: 'exact-centered',
  })!;
  const state = new SubspaceState(m.dimension);
  state.re.fill(0);
  state.im.fill(0);
  state.re[0] = 1;
  for (const g of r.layerGroups[0]!) state.applyFiberLaplacian(m.mixers[g]!, 0.37);
  assert.ok(Math.abs(state.re[1]!) + Math.abs(state.im[1]!) < 1e-15);
  assert.throws(
    () => certifySubspaceFiniteDepthAccessibility({ ...r, layerGroups: [[9]] }),
    /Unknown/,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareSubspaceOrderMatchedAblation,
  type SubspaceOrderMatchedAblationRequest,
} from '../src/research/subspace-order-matched-ablation.js';
const r: SubspaceOrderMatchedAblationRequest = {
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
        { group: 0, beta: 0.37 },
        { group: 1, beta: 0.37 },
      ],
    },
  ],
};
test('matched fixed angles and exact canonical model compare support-selected and reverse baseline order', () => {
  const e = compareSubspaceOrderMatchedAblation(r);
  assert.equal(e.status, 'simulated-comparison');
  assert.ok(e.evidence);
  assert.deepEqual(e.evidence.selectedLayerGroups, [[0, 1]]);
  assert.equal(e.evidence.baseline.globalOptimalMass, 0);
  assert.ok(e.evidence.globalOptimalMassDifference > 0);
  assert.equal(e.evidence.realizedImprovementGuaranteed, false);
  assert.equal(
    compareSubspaceOrderMatchedAblation({ ...r, baselineLayerGroups: [[0, 1]] }).evidence
      ?.globalOptimalMassDifference,
    0,
  );
  assert.throws(
    () => compareSubspaceOrderMatchedAblation({ ...r, baselineLayerGroups: [[0, 0]] }),
    /Unmatched/,
  );
});

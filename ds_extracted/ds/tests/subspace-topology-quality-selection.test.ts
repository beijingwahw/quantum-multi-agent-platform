import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectSubspaceTopologyQuality,
  type SubspaceTopologyQualitySelectionRequest,
} from '../src/research/subspace-topology-quality-selection.js';
const r: SubspaceTopologyQualitySelectionRequest = {
  problem: {
    taskIds: ['x', 'y'],
    agentIds: ['a', 'b', 'c'],
    weights: [
      [1, 10, 0],
      [10, 1, 0],
    ],
    ineligible: [
      [false, false, false],
      [false, false, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  },
  dimensionCap: 32,
  initialAssignment: [0, 1],
  candidates: [
    { id: 'legacy', buildOptions: { mixerTopology: 'legacy' } },
    { id: 'move-swap', buildOptions: { mixerTopology: 'move-and-swap' } },
  ],
  kernelCost: { fixedGroup: 1, perFiber: 0, perUpdatedState: 0 },
  maximumGroupApplications: 4,
  maximumDeclaredCost: 4,
  maxWork: 300000,
  maxStates: 1000,
  maxTransitions: 10000,
  maxDominanceComparisons: 1000,
  minimumNormalizedReachableQuality: { numerator: '1', denominator: '1' },
};
test('actual canonical assignment topology with swap fibers reaches exchange optimum at lower declared structural cost', () => {
  const e = selectSubspaceTopologyQuality(r);
  assert.equal(e.status, 'certified-finite-topology-selection');
  assert.equal(e.certificate?.selected?.id, 'move-swap');
  assert.equal(e.certificate?.selected?.declaredCost, 1);
  const old = e.certificate?.evaluated[0];
  assert.ok(old && 'declaredCost' in old);
  assert.equal(old.declaredCost, 3);
  assert.equal(e.certificate?.quantumAdvantageClaimAllowed, false);
});

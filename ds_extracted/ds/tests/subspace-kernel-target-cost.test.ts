import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectSubspaceKernelTargetCost,
  type SubspaceKernelTargetCostRequest,
} from '../src/research/subspace-kernel-target-cost.js';
import { optimizeSubspaceKernelBudgetedSequence } from '../src/research/subspace-kernel-budgeted-sequence.js';
const r: SubspaceKernelTargetCostRequest = {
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
  allowedGroups: [0, 1],
  kernelCost: { fixedGroup: 1, perFiber: 0, perUpdatedState: 1 },
  maximumGroupApplications: 6,
  maximumDeclaredCost: 18,
  maxWork: 100000,
  maxStates: 1000,
  maxTransitions: 1000,
  minimumNormalizedReachableQuality: { numerator: '1', denominator: '1' },
};
test('target-directed actual compact fiber cost search crosschecks complete structural kernel-cost frontier', () => {
  const e = selectSubspaceKernelTargetCost(r);
  assert.equal(e.status, 'certified-minimum-declared-kernel-target-cost');
  assert.equal(e.certificate?.targetSearch.declaredCost, 6);
  const full = optimizeSubspaceKernelBudgetedSequence(r);
  assert.equal(full.certificate?.sequence.declaredCost, 6);
  assert.equal(
    selectSubspaceKernelTargetCost({ ...r, maximumDeclaredCost: 3 }).status,
    'no-target-within-declared-bounds',
  );
  assert.equal(e.certificate?.quantumHardwareCostClaimAllowed, false);
});

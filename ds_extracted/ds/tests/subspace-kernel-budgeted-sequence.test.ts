import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeSubspaceKernelBudgetedSequence,
  type SubspaceKernelBudgetedSequenceRequest,
} from '../src/research/subspace-kernel-budgeted-sequence.js';
const r: SubspaceKernelBudgetedSequenceRequest = {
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
  maximumGroupApplications: 2,
  maximumDeclaredCost: 6,
  maxWork: 100000,
  maxStates: 1000,
  maxTransitions: 1000,
};
test('actual compact fiber-run cardinalities bind declared work cost to exact structural sequence', () => {
  const e = optimizeSubspaceKernelBudgetedSequence(r);
  assert.equal(e.status, 'certified-optimal-declared-kernel-sequence');
  assert.deepEqual(
    e.certificate?.groupCosts.map((x) => [x.fibers, x.updatedStates, x.declaredCost]),
    [
      [1, 2, 3],
      [1, 2, 3],
    ],
  );
  assert.deepEqual(e.certificate?.sequence.selectedGroupSequence, [0, 1]);
  assert.equal(e.certificate?.sequence.declaredCost, 6);
  assert.equal(
    optimizeSubspaceKernelBudgetedSequence({ ...r, maximumDeclaredCost: 3 }).certificate?.sequence
      .structural.globalOptimumStructurallyAccessible,
    false,
  );
  assert.equal(e.certificate?.quantumHardwareCostClaimAllowed, false);
});

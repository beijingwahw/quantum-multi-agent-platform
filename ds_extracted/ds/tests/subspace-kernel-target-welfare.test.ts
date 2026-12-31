import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceKernelTargetWelfare,
  type SubspaceKernelTargetWelfareRequest,
} from '../src/research/subspace-kernel-target-welfare.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const r: SubspaceKernelTargetWelfareRequest = {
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
  maxIndependentNodes: 1000,
  maxIndependentWork: 10000,
  maxScoreReplayWork: 10000,
};
test('minimum declared kernel target witness independently verifies actual scheduling assignment and exact welfare', () => {
  const e = certifySubspaceKernelTargetWelfare(r);
  assert.equal(e.status, 'certified-minimum-kernel-cost-exact-welfare-witness');
  assert.ok(e.certificate);
  assert.equal(e.certificate.kernelTarget.targetSearch.declaredCost, 6);
  assert.equal(e.certificate.welfare.globalOptimumWelfareUnits, exactBinary64Units(9).toString());
  assert.deepEqual(e.certificate.welfare.bestReachableAssignment, [1, 0]);
  assert.equal(
    certifySubspaceKernelTargetWelfare({ ...r, maxIndependentNodes: 1 }).status,
    'independent-welfare-proof-withheld',
  );
});

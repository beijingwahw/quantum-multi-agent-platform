import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  crosscheckSubspaceStructuralWelfare,
  type SubspaceStructuralWelfareCrosscheckRequest,
} from '../src/research/subspace-structural-welfare-crosscheck.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const r: SubspaceStructuralWelfareCrosscheckRequest = {
  problem: {
    taskIds: ['x', 'y'],
    agentIds: ['a', 'b'],
    weights: [
      [1e17, 1e17],
      [1, 2],
    ],
    ineligible: [
      [false, false],
      [false, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  },
  buildOptions: {},
  dimensionCap: 16,
  initialBasisIndices: [1],
  layerGroups: [],
  maxWork: 100000,
  maxIndependentNodes: 1000,
  maxIndependentWork: 10000,
  maxScoreReplayWork: 10000,
};
test('independent original dyadic assignment census preserves hidden objective gap under rounded equal welfare', () => {
  const e = crosscheckSubspaceStructuralWelfare(r);
  assert.equal(e.status, 'certified-independent-welfare-crosscheck');
  assert.ok(e.certificate);
  assert.equal(e.certificate.independentlyEnumeratedFeasibleAssignments, 2);
  assert.equal(
    BigInt(e.certificate.globalOptimumWelfareUnits) -
      BigInt(e.certificate.reachableBestWelfareUnits),
    exactBinary64Units(1),
  );
  assert.equal(e.certificate.structural.globalOptimumStructurallyAccessible, false);
  assert.deepEqual(e.certificate.bestReachableAssignment, [1, 0]);
  assert.equal(
    crosscheckSubspaceStructuralWelfare({ ...r, maxIndependentNodes: 1 }).status,
    'global-enumeration-withheld',
  );
  assert.equal(
    crosscheckSubspaceStructuralWelfare({ ...r, maxScoreReplayWork: 1 }).status,
    'score-replay-budget-exhausted',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admitSubspaceStructuralTarget,
  type SubspaceStructuralTargetAdmissionRequest,
} from '../src/research/subspace-structural-target-admission.js';
const r: SubspaceStructuralTargetAdmissionRequest = {
  minimumNormalizedReachableQuality: { numerator: '1', denominator: '1' },
  simulation: {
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
    layers: [
      {
        gamma: 0.3,
        mixers: [
          { group: 1, beta: 0.37 },
          { group: 0, beta: 0.37 },
        ],
      },
    ],
    maxWork: 100000,
  },
};
test('structurally impossible exact objective target refuses before state-vector execution, admitted path is not a performance promise', () => {
  const refused = admitSubspaceStructuralTarget(r);
  assert.equal(refused.status, 'structural-target-refused');
  assert.equal(refused.evidence?.simulationExecuted, false);
  assert.equal(refused.evidence?.simulation, null);
  const accepted = admitSubspaceStructuralTarget({
    ...r,
    simulation: {
      ...r.simulation,
      layers: [
        {
          gamma: 0.3,
          mixers: [
            { group: 0, beta: 0.37 },
            { group: 1, beta: 0.37 },
          ],
        },
      ],
    },
  });
  assert.equal(accepted.status, 'necessary-structural-target-admitted-and-simulated');
  assert.ok((accepted.evidence?.simulation?.globalOptimalMass ?? 0) > 0);
});

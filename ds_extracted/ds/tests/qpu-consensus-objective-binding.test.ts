import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossBackendConsensus } from '../src/core/qpu/cross-backend-consensus.js';
import {
  assignmentObjectiveDigest,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import type { QpuSampleSet } from '../src/core/qpu/quantum-backend.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 1]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 5,
  penaltyCapacity: 5,
};
const samples: QpuSampleSet = {
  spins: [[-1, 1]],
  occurrences: [1],
  energies: [],
  realHardware: false,
  solver: 'fixture',
};
test('same shape but different declared assignment objectives cannot be pooled', () => {
  const other = { ...p, weights: [[1, 2]] };
  const digest = assignmentObjectiveDigest(other, 'hardware-qubo');
  assert.throws(
    () => crossBackendConsensus(p, [{ backend: 'other', samples, objectiveDigest: digest }]),
    /objective digest mismatch/,
  );
});
test('legacy unbound evidence is explicitly distinguished from all declared bindings, strict mode blocks missing', () => {
  const digest = assignmentObjectiveDigest(p, 'hardware-qubo');
  const partial = crossBackendConsensus(p, [
    { backend: 'a', samples, objectiveDigest: digest },
    { backend: 'b', samples },
  ]);
  assert.deepEqual(partial.objectiveBinding, {
    status: 'partially-unbound',
    unboundBackends: ['b'],
  });
  assert.throws(
    () =>
      crossBackendConsensus(p, [{ backend: 'b', samples }], {
        requireMatchedObjectiveDigest: true,
      }),
    /missing objective digest/,
  );
  const all = crossBackendConsensus(p, [{ backend: 'a', samples, objectiveDigest: digest }], {
    requireMatchedObjectiveDigest: true,
  });
  assert.deepEqual(all.objectiveBinding, { status: 'all-declared-match', unboundBackends: [] });
  assert.equal(all.objectiveDigest, digest);
});

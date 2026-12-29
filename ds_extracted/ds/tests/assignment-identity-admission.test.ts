import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignmentObjectiveDigest,
  toIsing,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
const p: AssignmentProblem = {
  taskIds: ['t0', 't1'],
  agentIds: ['a', 'b'],
  weights: [
    [1, 2],
    [2, 1],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 4,
  penaltyCapacity: 4,
};
test('duplicate labels cannot give one physical agent two independent QPU capacities', async () => {
  let calls = 0;
  const backend: QuantumBackend = {
    name: 'fixture',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async () => {
      calls++;
      return {
        spins: [[-1, 1, 1, -1]],
        occurrences: [1],
        energies: [],
        solver: 'fixture',
        realHardware: false,
      };
    },
  };
  const q = { ...p, agentIds: ['a', 'a'] };
  await assert.rejects(() => solveAssignmentOnBackend(q, backend), /distinct.*agentIds/);
  assert.equal(calls, 0);
  assert.throws(() => assignmentObjectiveDigest(q, 'hardware-qubo'), /distinct.*agentIds/);
  assert.throws(() => toIsing(q), /distinct.*agentIds/);
});
test('distinct nonempty literal task and agent identities are mandatory but namespaces remain separate', () => {
  assert.throws(
    () => assignmentObjectiveDigest({ ...p, taskIds: ['t', 't'] }, 'legacy-filtered'),
    /distinct.*taskIds/,
  );
  assert.throws(
    () => assignmentObjectiveDigest({ ...p, taskIds: [' ', 't'] }, 'hardware-qubo'),
    /nonempty.*taskIds/,
  );
  assert.doesNotThrow(() =>
    assignmentObjectiveDigest({ ...p, taskIds: ['a', 'b'] }, 'hardware-qubo'),
  );
});

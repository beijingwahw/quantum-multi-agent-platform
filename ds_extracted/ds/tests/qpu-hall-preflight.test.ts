import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
test('direct QPU request with a Hall-deficient eligibility mask cannot reach the backend', async () => {
  const p: AssignmentProblem = {
    taskIds: ['a', 'b'],
    agentIds: ['x', 'y'],
    weights: [
      [1, 1],
      [1, 1],
    ],
    ineligible: [
      [false, true],
      [false, true],
    ],
    couplings: new Map(),
    penaltyCapacity: 2,
    penaltyOneHot: 2,
  };
  let calls = 0;
  const backend: QuantumBackend = {
    name: 'counted',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async () => {
      calls++;
      return {
        spins: [[-1, 1, 1, -1]],
        energies: [],
        occurrences: [1],
        solver: 'counted',
        realHardware: false,
      };
    },
  };
  await assert.rejects(() => solveAssignmentOnBackend(p, backend), /infeasible.*before backend/);
  assert.equal(calls, 0);
  const a = await solveAssignmentOnBackend(
    {
      ...p,
      ineligible: [
        [false, true],
        [true, false],
      ],
    },
    backend,
  );
  assert.deepEqual(a.assignment, [0, 1]);
  assert.equal(calls, 1);
});

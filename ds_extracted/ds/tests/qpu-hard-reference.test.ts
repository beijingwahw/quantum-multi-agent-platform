import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import { type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { type QuantumBackend } from '../src/core/qpu/quantum-backend.js';
const p: AssignmentProblem = {
  taskIds: ['t1', 't2'],
  agentIds: Array.from({ length: 9 }, (_, i) => 'a' + i),
  weights: [Array.from({ length: 9 }, (_, i) => i), Array.from({ length: 9 }, (_, i) => i * 2)],
  ineligible: Array.from({ length: 2 }, () => Array<boolean>(9).fill(false)),
  couplings: new Map(),
  penaltyOneHot: 30,
  penaltyCapacity: 30,
};
function backend(a: number[], onCall: () => void = () => {}): QuantumBackend {
  return {
    name: 'declared-synthetic',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: (_h, _j, _n, options) => {
      onCall();
      assert.equal(options?.hardReference, undefined);
      return Promise.resolve({
        spins: [Array.from({ length: 18 }, (_, q) => (a.includes(q) ? -1 : 1))],
        energies: [],
        occurrences: [10],
        solver: 'synthetic',
        realHardware: false,
      });
    },
  };
}
test('explicit hard reference certifies original objective beyond the small QPU cutoff', async () => {
  const r = await solveAssignmentOnBackend(p, backend([0, 10]), {
    hardReference: { maxNodes: 1000, maxWork: 1000000 },
  });
  assert.equal(r.welfareEvidence?.referenceStatus, 'exact-hard-bound');
  assert.equal(r.welfareEvidence?.hardReference?.optimumProved, true);
  assert.deepEqual(r.optimality, { achieved: 2, optimal: 23, ratio: 2 / 23 });
  assert.equal(
    r.welfareEvidence?.hardReference?.observedGapUpperUnits,
    r.welfareEvidence?.hardReference?.observedGapLowerUnits,
  );
});
test('exhausted hard reference preserves admissible exact bound and never substitutes numeric optimum', async () => {
  const r = await solveAssignmentOnBackend(p, backend([0, 10]), {
    hardReference: { maxNodes: 1, maxWork: 1 },
  });
  assert.equal(r.welfareEvidence?.referenceStatus, 'bounded-hard-reference');
  assert.equal(r.optimality, undefined);
  assert.equal(r.welfareEvidence?.hardReference?.observedGapLowerUnits, '0');
  assert.ok(BigInt(r.welfareEvidence?.hardReference?.observedGapUpperUnits ?? '0') > 0n);
});
test('invalid proof budget or independently impossible problem fails before any backend call', async () => {
  let calls = 0;
  const b = backend([0, 10], () => {
    calls++;
  });
  await assert.rejects(
    () => solveAssignmentOnBackend(p, b, { hardReference: { maxNodes: 0, maxWork: 1 } }),
    /bounded/,
  );
  const q = { ...p, ineligible: [Array<boolean>(9).fill(true), p.ineligible[1]!] };
  await assert.rejects(
    () => solveAssignmentOnBackend(q, b, { hardReference: { maxNodes: 100, maxWork: 1000 } }),
    /infeasible/,
  );
  assert.equal(calls, 0);
});

test('local backend and production scheduler forward the hard proof as frozen round evidence', async () => {
  const { LocalQuantumBackend } = await import('../src/core/qpu/quantum-backend.js');
  const local = await solveAssignmentOnBackend(p, new LocalQuantumBackend(), {
    hardReference: { maxNodes: 1000, maxWork: 1000000 },
  });
  assert.equal(local.welfareEvidence?.referenceStatus, 'exact-hard-bound');
  assert.equal(local.optimality?.ratio, 1);
  const { QuantumScheduler } = await import('../src/core/quantum-scheduler.js');
  const { makeAgent, makeTask } = await import('./helpers/fixtures.js');
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.registerAgent(makeAgent('b', ['js']));
    s.submitTask(makeTask('one', 'js'));
    const mock: QuantumBackend = {
      name: 'synthetic',
      realHardware: false,
      isAvailable: () => true,
      solveIsing: () =>
        Promise.resolve({
          spins: [[-1, 1]],
          energies: [],
          occurrences: [1],
          solver: 'mock',
          realHardware: false,
        }),
    };
    const r = await s.scheduleBatchQuantumQpu(mock, {
      hardReference: { maxNodes: 1000, maxWork: 1000000 },
    });
    assert.equal(r.assigned, 1);
    assert.equal(r.qpuObjectiveEvidence?.referenceStatus, 'exact-hard-bound');
    assert.equal(r.qpuObjectiveEvidence?.hardReference?.optimumProved, true);
  } finally {
    s.shutdown();
  }
});

test('an independently bounded feasible sample can close the proof even at a one-operation search limit', async () => {
  const q = {
    ...p,
    weights: [
      Array.from({ length: 9 }, (_, i) => (i === 0 ? 10 : 0)),
      Array.from({ length: 9 }, (_, i) => (i === 1 ? 20 : 0)),
    ],
  };
  const r = await solveAssignmentOnBackend(q, backend([0, 10]), {
    hardReference: { maxNodes: 1, maxWork: 1 },
  });
  assert.equal(r.welfareEvidence?.hardReference?.searchStatus, 'budget-exhausted');
  assert.equal(r.welfareEvidence?.hardReference?.classicalIncumbentUnits, null);
  assert.equal(r.welfareEvidence?.hardReference?.optimumProved, true);
  assert.deepEqual(r.optimality, { achieved: 30, optimal: 30, ratio: 1 });
});

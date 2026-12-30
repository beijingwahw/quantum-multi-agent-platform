import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { LocalQuantumBackend } from '../src/core/qpu/quantum-backend.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import { certifyAssignmentIsingSeparation } from '../src/research/assignment-ising-separation.js';
import { QpuElapsedDeadline } from '../src/core/qpu/qpu-elapsed-deadline.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import type { QuantumBackend, QpuSolveOptions } from '../src/core/qpu/quantum-backend.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a'],
  weights: [[1]],
  ineligible: [[false]],
  couplings: new Map(),
  penaltyOneHot: 2,
  penaltyCapacity: 2,
};
function backend(onCall: (o: QpuSolveOptions | undefined) => void): QuantumBackend {
  return {
    name: 'budget',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async (_h, _j, _n, o) => {
      onCall(o);
      return {
        spins: [[-1]],
        occurrences: [1],
        energies: [],
        solver: 'budget',
        realHardware: false,
      };
    },
  };
}
const clock = (times: number[]) => () => {
  const v = times.shift();
  if (v === undefined) throw new Error('unexpected clock read');
  return v;
};
test('remaining solve budget caps the backend timeout and covers independent result validation', async () => {
  let passed: QpuSolveOptions | undefined;
  const r = await solveAssignmentOnBackend(
    p,
    backend((o) => {
      passed = o;
    }),
    { assignmentSolveTimeoutMs: 20, timeoutMs: 50 },
    clock([0, 7, 12, 16]),
  );
  assert.equal(passed?.timeoutMs, 13);
  assert.equal(passed?.assignmentSolveTimeoutMs, undefined);
  assert.deepEqual(r.assignmentSolveBudget, {
    limitMs: 20,
    remainingWholeMs: 4,
    scope: 'assignment-solve-bridge',
  });
});
test('pre-submit, late backend and post-validation expiry never produce an applyable result', async () => {
  let calls = 0;
  const b = backend(() => {
    calls++;
  });
  await assert.rejects(
    () => solveAssignmentOnBackend(p, b, { assignmentSolveTimeoutMs: 20 }, clock([0, 21])),
    /timed out/,
  );
  assert.equal(calls, 0);
  await assert.rejects(
    () => solveAssignmentOnBackend(p, b, { assignmentSolveTimeoutMs: 20 }, clock([0, 1, 21])),
    /timed out/,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    () => solveAssignmentOnBackend(p, b, { assignmentSolveTimeoutMs: 20 }, clock([0, 1, 2, 21])),
    /timed out/,
  );
  assert.equal(calls, 2);
});

test('local solver obeys bridge admission deadline without a provider call', async () => {
  const local = new LocalQuantumBackend({ tau: 1, steps: 1 });
  const r = await solveAssignmentOnBackend(
    p,
    local,
    // Let the independent real local cooperative timer stay out of this
    // deterministic bridge-clock assertion even on an instrumented CI host.
    { assignmentSolveTimeoutMs: 5000 },
    clock([0, 1, 2, 3]),
  );
  assert.equal(r.assignmentSolveBudget?.remainingWholeMs, 4997);
  await assert.rejects(
    () =>
      solveAssignmentOnBackend(p, local, { assignmentSolveTimeoutMs: 5000 }, clock([0, 1, 5001])),
    /timed out/,
  );
});

test('scheduler exposes the monotonic solve-bridge budget rather than labelling it whole-batch timing', async () => {
  const scheduler = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    scheduler.registerAgent({
      id: 'a',
      name: 'a',
      type: 'developer',
      capabilities: ['js'],
      state: 'idle',
      load: 0,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: [],
      lastHeartbeat: new Date(),
    });
    scheduler.submitTask({
      name: 't',
      type: 'batch',
      priority: 'high',
      requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
    const result = await scheduler.scheduleBatchQuantumQpu(
      backend(() => {}),
      { assignmentSolveTimeoutMs: 1000 },
    );
    assert.equal(result.assigned, 1);
    assert.equal(result.executionEvidence?.assignmentSolveBudget?.scope, 'assignment-solve-bridge');
    assert.ok(result.executionEvidence.assignmentSolveBudget.remainingWholeMs > 0);
  } finally {
    scheduler.shutdown();
  }
});

test('optional timing evidence covers real bridge boundaries and is not sent to backend', async () => {
  let seen: QpuSolveOptions | undefined;
  const a = await solveAssignmentOnBackend(
    p,
    backend((o) => {
      seen = o;
    }),
    { captureAssignmentTiming: true },
    clock([10, 13, 18, 20]),
  );
  assert.deepEqual(a.assignmentTiming, {
    scope: 'assignment-solve-bridge',
    origin: 'local-monotonic-clock',
    preprocessEndMs: 3,
    backendEndMs: 8,
    elapsedMs: 10,
  });
  assert.equal(seen?.captureAssignmentTiming, undefined);
  await assert.rejects(
    () =>
      solveAssignmentOnBackend(
        p,
        backend(() => {}),
        { captureAssignmentTiming: true },
        clock([10, 9]),
      ),
    /monotonic/,
  );
});

test('options snapshot cost is included in bridge deadline and dispatch cannot hide it', async () => {
  let now = 0,
    calls = 0;
  const options: QpuSolveOptions = { assignmentSolveTimeoutMs: 20 };
  Object.defineProperty(options, 'numReads', {
    enumerable: true,
    get: () => {
      now = 21;
      return 1;
    },
  });
  await assert.rejects(
    () =>
      solveAssignmentOnBackend(
        p,
        backend(() => {
          calls++;
        }),
        options,
        () => now,
      ),
    /timed out/,
  );
  assert.equal(calls, 0);
});
test('combined capture and deadline share the same entry timestamp rather than starting two clocks', async () => {
  const report = await solveAssignmentOnBackend(
    p,
    backend(() => {}),
    { assignmentSolveTimeoutMs: 20, captureAssignmentTiming: true },
    clock([0, 2, 3, 7, 8, 10, 11]),
  );
  assert.equal(report.assignmentTiming?.elapsedMs, 10);
  assert.equal(report.assignmentSolveBudget?.remainingWholeMs, 9);
});

test('expected rounded host Ising identity is checked before dispatch and never forwarded to provider', async () => {
  const digest = certifyAssignmentIsingSeparation(p, {
    additiveTolerance: 0,
    maxStates: 8,
  }).isingModelDigest!;
  let calls = 0;
  const b = backend((o) => {
    calls++;
    assert.equal(o?.expectedHostIsingDigest, undefined);
  });
  const result = await solveAssignmentOnBackend(p, b, { expectedHostIsingDigest: digest });
  assert.equal(result.verifiedHostIsingDigest, digest);
  await assert.rejects(
    () =>
      solveAssignmentOnBackend({ ...p, penaltyOneHot: 9 }, b, { expectedHostIsingDigest: digest }),
    /digest mismatch/,
  );
  await assert.rejects(
    () => solveAssignmentOnBackend(p, b, { expectedHostIsingDigest: 'bad' }),
    /Invalid expected/,
  );
  assert.equal(calls, 1);
});

test('host digest identity verification remains distinct from a local classical execution route', async () => {
  const digest = certifyAssignmentIsingSeparation(p, {
    additiveTolerance: 0,
    maxStates: 8,
  }).isingModelDigest!;
  const local = new LocalQuantumBackend({ tau: 1, steps: 1 });
  const report = await solveAssignmentOnBackend(p, local, { expectedHostIsingDigest: digest });
  assert.equal(report.verifiedHostIsingDigest, digest);
  assert.equal(report.realHardware, false);
});

test('original shared deadline prevents any inter-stage gap from restarting the bridge allowance', async () => {
  let now = 0,
    calls = 0;
  const shared = new QpuElapsedDeadline(20, () => now, 'shared assignment');
  now = 21;
  await assert.rejects(
    () =>
      solveAssignmentOnBackend(
        p,
        backend(() => {
          calls++;
        }),
        { assignmentSolveTimeoutMs: 10 },
        () => 0,
        shared,
      ),
    /timed out/,
  );
  assert.equal(calls, 0);
  now = 0;
  const active = new QpuElapsedDeadline(20, () => now, 'shared assignment');
  now = 17;
  const result = await solveAssignmentOnBackend(
    p,
    backend((o) => {
      calls++;
      assert.equal(o?.timeoutMs, 3);
    }),
    { assignmentSolveTimeoutMs: 10 },
    () => 0,
    active,
  );
  assert.equal(result.assignmentSolveBudget?.remainingWholeMs, 3);
  assert.equal(calls, 1);
  await assert.rejects(
    () =>
      solveAssignmentOnBackend(
        p,
        backend(() => {}),
        {},
        () => 0,
        active,
      ),
    /explicit bridge budget/,
  );
});

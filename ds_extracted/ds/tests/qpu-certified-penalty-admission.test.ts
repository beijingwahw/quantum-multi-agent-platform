import test from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
const policy = {
  additiveTolerance: 0.1,
  maxIntegerPenalty: 20,
  maxStates: 16,
  maxCompiledVerifications: 8,
};
function setup(
  maxStates = 16,
  requiredUniformIsingRadius?: { radius: number; maxPairWork: number },
) {
  const config = {
    scheduling: {
      autoSchedule: false,
      quantum: {
        certifiedQpuPenaltyCalibration: {
          ...policy,
          maxStates,
          ...(requiredUniformIsingRadius === undefined ? {} : { additiveTolerance: 0 }),
          ...(requiredUniformIsingRadius === undefined ? {} : { requiredUniformIsingRadius }),
        },
      },
    },
  };
  const scheduler = new QuantumScheduler(config);
  scheduler.registerAgent(makeAgent('a', ['common']));
  scheduler.registerAgent(makeAgent('b', ['common']));
  const task = scheduler.submitTask(makeTask('pending', 'common'));
  let calls = 0;
  const backend: QuantumBackend = {
    name: 'penalty-fixture',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async () => {
      calls++;
      return {
        spins: [
          [-1, 1],
          [1, -1],
        ],
        occurrences: [10, 10],
        energies: [],
        solver: 'injected-fixture',
        realHardware: false,
      };
    },
  };
  return { scheduler, task, backend, config, calls: () => calls };
}
test('actual QPU scheduling path binds proven penalty fields before the injected backend call', async () => {
  const x = setup();
  try {
    // Caller cannot mutate the validated configuration after construction.
    x.config.scheduling.quantum.certifiedQpuPenaltyCalibration.maxStates = 1;
    const report = await x.scheduler.scheduleBatchQuantumQpu(x.backend);
    const evidence = report.executionEvidence?.certifiedPenaltyCalibration;
    assert.equal(x.calls(), 1);
    assert.equal(report.assigned, 1);
    assert.ok(evidence);
    assert.equal(evidence.scope, 'exact-host-penalty-calibration-not-analog-precision');
    assert.ok(BigInt(evidence.compiledMarginNumerator!) > BigInt(evidence.toleranceNumerator));
    assert.ok(BigInt(evidence.primitiveMarginNumerator!) > BigInt(evidence.toleranceNumerator));
    assert.match(evidence.compiledProblemDigest, /^[a-f0-9]{64}$/);
    assert.match(evidence.isingModelDigest, /^[a-f0-9]{64}$/);
    assert.equal(report.executionEvidence?.verifiedHostIsingDigest, evidence.isingModelDigest);
    assert.equal(evidence.isingAllFeasibleMinimizersHardOptimal, true);
    assert.ok(BigInt(evidence.isingMarginNumerator!) > BigInt(evidence.toleranceNumerator));
    assert.deepEqual(x.scheduler.checkInvariants(), []);
  } finally {
    x.scheduler.shutdown();
  }
});
test('strict opt-in calibration exhaustion withholds the backend call and preserves pending work', async () => {
  const x = setup(1);
  try {
    await assert.rejects(
      x.scheduler.scheduleBatchQuantumQpu(x.backend),
      /withheld backend call.*budget-exhausted/,
    );
    assert.equal(x.calls(), 0);
    assert.equal(x.task.status, 'pending');
    assert.deepEqual(x.scheduler.checkInvariants(), []);
  } finally {
    x.scheduler.shutdown();
  }
  assert.throws(
    () =>
      new QuantumScheduler({
        scheduling: { quantum: { certifiedQpuPenaltyCalibration: { ...policy, maxStates: 0 } } },
      }),
    /Invalid certified QPU/,
  );
});

test('actual certified backend bridge reports the shared original and reduced assignment wall budget', async () => {
  const x = setup();
  try {
    const report = await x.scheduler.scheduleBatchQuantumQpu(x.backend, {
      assignmentSolveTimeoutMs: 10000,
      captureAssignmentTiming: true,
    });
    const evidence = report.executionEvidence?.certifiedPenaltyCalibration,
      budget = report.executionEvidence?.assignmentSolveBudget;
    assert.ok(evidence);
    assert.ok(budget);
    assert.equal(evidence.originalAssignmentBudgetMs, 10000);
    assert.ok(evidence.hostPreparationElapsedMs >= 0);
    assert.ok(
      evidence.remainingBridgeBudgetMs !== undefined && evidence.remainingBridgeBudgetMs <= 10000,
    );
    assert.equal(budget.limitMs, evidence.remainingBridgeBudgetMs);
    assert.ok(budget.remainingWholeMs <= budget.limitMs);
    assert.equal(x.calls(), 1);
  } finally {
    x.scheduler.shutdown();
  }
});

test('actual QPU scheduler applies nested declared-radius policy snapshot and withholds exhausted radius proofs', async () => {
  const radius = { radius: 0, maxPairWork: 1000 };
  const accepted = setup(16, radius);
  try {
    radius.maxPairWork = 1;
    const report = await accepted.scheduler.scheduleBatchQuantumQpu(accepted.backend);
    assert.equal(accepted.calls(), 1);
    assert.ok(report.executionEvidence?.certifiedPenaltyCalibration?.uniformIsingRadiusEvidence);
  } finally {
    accepted.scheduler.shutdown();
  }
  const rejected = setup(16, { radius: 0, maxPairWork: 1 });
  try {
    await assert.rejects(
      rejected.scheduler.scheduleBatchQuantumQpu(rejected.backend),
      /ising-radius-not-certified/,
    );
    assert.equal(rejected.calls(), 0);
    assert.equal(rejected.task.status, 'pending');
  } finally {
    rejected.scheduler.shutdown();
  }
  assert.throws(
    () =>
      new QuantumScheduler({
        scheduling: {
          quantum: {
            certifiedQpuPenaltyCalibration: {
              ...policy,
              requiredUniformIsingRadius: { radius: -1, maxPairWork: 1 },
            },
          },
        },
      }),
    /uniform Ising radius/,
  );
});

test('caller-supplied stale host digest conflicts with the prepared penalty certificate before backend submission', async () => {
  const x = setup();
  try {
    await assert.rejects(
      x.scheduler.scheduleBatchQuantumQpu(x.backend, { expectedHostIsingDigest: '0'.repeat(64) }),
      /Conflicting expected rounded host Ising digest/,
    );
    assert.equal(x.calls(), 0);
    assert.equal(x.task.status, 'pending');
  } finally {
    x.scheduler.shutdown();
  }
});

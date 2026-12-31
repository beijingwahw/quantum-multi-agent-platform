import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { Agent, Task } from '../src/types/quantum-types.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';

function fixture(): QuantumScheduler {
  const scheduler = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: 'quantum-qaoa',
      autoSchedule: false,
      quantum: {
        subspaceCap: 1,
        qubitCap: 2,
        layers: 3,
        select: 'shots-best',
        shots: 256,
        seed: 12,
      },
    },
  });
  const agent = (id: string, load: number): Agent => ({
    id,
    name: id,
    type: 'developer',
    capabilities: ['js'],
    state: 'idle',
    load,
    position: { x: 0, y: 0, z: 0 },
    quantumEntanglement: [],
    lastHeartbeat: new Date(),
  });
  const task = (name: string): Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'quantumState'> => ({
    name,
    type: 'batch',
    priority: 'high',
    requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
    dependencies: [],
    estimatedDuration: 100,
    actualDuration: 0,
    status: 'pending',
  });
  scheduler.registerAgent(agent('a', 0));
  scheduler.registerAgent(agent('b', 50));
  scheduler.submitTask(task('T1'));
  scheduler.submitTask(task('T2'));
  return scheduler;
}

for (const asyncMode of [false, true]) {
  test(`fullspace chunks exclude earlier occupied agents (${asyncMode ? 'async' : 'sync'})`, async () => {
    const scheduler = fixture();
    try {
      const report = asyncMode
        ? await scheduler.scheduleBatchQuantumAsync()
        : scheduler.scheduleBatchQuantum();
      assert.equal(report.representation, 'fullspace');
      assert.equal(report.solutions.length, 2);
      assert.equal(report.assigned, 2);
      assert.deepEqual(
        report.assignments.map((a) => [a.taskName, a.agentId]),
        [
          ['T1', 'a'],
          ['T2', 'b'],
        ],
      );
      assert.ok(scheduler.getTasks().every((t) => t.status === 'assigned'));
      assert.equal(report.optimalityEvidence?.scope, 'solved-round-local-objectives');
      assert.equal(report.optimalityEvidence?.appliedAssignments, 2);
      assert.equal(report.optimalityEvidence?.fullyAppliedRounds, 2);
      assert.equal(report.optimalityEvidence?.batchGlobalOptimalityProven, false);
      assert.ok(report.solutions.every((s) => s.application?.fullyApplied));
      assert.equal(report.optimalityEvidence.exactLocalSolverReferenceComplete, true);
      assert.ok(
        report.solutions.every(
          (s) =>
            s.solverObjectiveEvidence?.referenceStatus === 'exact-small' &&
            s.solverObjectiveEvidence.exactGapUnits === '0',
        ),
      );
      assert.equal(
        report.optimalityEvidence.exactAppliedWelfareUnits,
        report.solutions
          .reduce((sum, s) => sum + BigInt(s.application!.exactAppliedWelfareUnits), 0n)
          .toString(),
      );
      assert.ok(
        Math.abs(
          report.optimalityEvidence.appliedWelfareOnSolvedModels - report.optimality!.achieved,
        ) < 1e-10,
      );
    } finally {
      scheduler.shutdown();
    }
  });
}

test('QPU frozen solver witness is not an applied optimum after eligibility changes', async () => {
  const scheduler = fixture();
  const backend: QuantumBackend = {
    name: 'simulated-stale-eligibility',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async (h, j, nqubits) => {
      assert.equal(nqubits, 4);
      const spins = [-1, 1, 1, -1]; // frozen assignment T1→a, T2→b
      let energy = h.reduce((sum, value, i) => sum + value * spins[i]!, 0);
      for (const [key, value] of j)
        energy += value * spins[Math.floor(key / nqubits)]! * spins[key % nqubits]!;
      // updateAgent replaces the registry object, leaving the old pool
      // snapshot apparently idle and capable during the QPU await.
      await Promise.resolve();
      scheduler.updateAgent({ id: 'a', capabilities: ['different'] });
      return {
        spins: [spins],
        energies: [energy],
        occurrences: [1],
        solver: 'simulated-stale-eligibility',
        realHardware: false,
      };
    },
  };
  try {
    const report = await scheduler.scheduleBatchQuantumQpu(backend, { numReads: 1 });
    assert.equal(report.representation, 'qpu');
    assert.equal(report.assigned, 1);
    assert.deepEqual(
      report.assignments.map((a) => [a.taskName, a.agentId]),
      [['T2', 'b']],
    );
    assert.equal(scheduler.getTasks().find((t) => t.name === 'T1')?.status, 'pending');
    const application = report.solutions[0]!.application!;
    assert.equal(application.solverWitnessValid, true);
    assert.equal(application.plannedTasks, 2);
    assert.equal(application.appliedTasks, 1);
    assert.equal(application.fullyApplied, false);
    assert.equal(
      application.exactAppliedWelfareUnits,
      report.optimalityEvidence?.exactAppliedWelfareUnits,
    );
    assert.equal(application.exactAppliedWelfareExponent2, -1074);
    assert.ok(
      BigInt(application.exactAppliedWelfareUnits) < BigInt(report.qpuObjectiveEvidence!.units),
    );
    assert.ok(application.appliedWelfareOnSolvedModel < report.solutions[0]!.welfare);
    assert.equal(report.optimalityEvidence?.scope, 'solved-round-local-objectives');
    assert.equal(report.optimalityEvidence?.fullyAppliedRounds, 0);
    assert.equal(report.optimalityEvidence?.batchGlobalOptimalityProven, false);
  } finally {
    scheduler.shutdown();
  }
});

test('asynchronous QPU report names the frozen task and requested backend even if live identities change', async () => {
  const scheduler = fixture(),
    first = scheduler.getTasks().find((t) => t.name === 'T1')!,
    original = first.id,
    ids = scheduler.getTasks().map((t) => t.id);
  const backend = {
    name: 'original-backend',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async () => {
      await Promise.resolve();
      first.id = 'other-live-id';
      backend.name = 'mutated-backend';
      return {
        spins: [[-1, 1, 1, -1]],
        energies: [],
        occurrences: [1],
        solver: 'fixture',
        realHardware: false,
      };
    },
  } satisfies QuantumBackend;
  try {
    const report = await scheduler.scheduleBatchQuantumQpu(backend);
    assert.deepEqual(report.solutions[0]?.taskIds, ids);
    assert.equal(report.executionEvidence?.requestedBackend, 'original-backend');
    assert.equal(report.executionEvidence?.executedBackend, 'original-backend');
    assert.equal(report.assigned, 1);
    assert.equal(report.assignments[0]?.taskName, 'T2');
  } finally {
    first.id = original;
    scheduler.shutdown();
  }
});

test('small subspace scheduling reports exact local optimum evidence without claiming global optimum', async () => {
  const { makeAgent, makeTask } = await import('./helpers/fixtures.js');
  const scheduler = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-annealing',
      quantum: { subspaceCap: 100 },
    },
  });
  try {
    scheduler.registerAgent(makeAgent('a', ['js']));
    scheduler.registerAgent(makeAgent('b', ['js']));
    scheduler.submitTask(makeTask('one', 'js'));
    const r = scheduler.scheduleBatchQuantum();
    assert.equal(r.representation, 'subspace');
    assert.equal(r.solutions[0]?.solverObjectiveEvidence?.referenceStatus, 'exact-small');
    assert.equal(r.optimalityEvidence?.exactLocalSolverReferenceComplete, true);
    assert.equal(r.optimalityEvidence?.batchGlobalOptimalityProven, false);
  } finally {
    scheduler.shutdown();
  }
});

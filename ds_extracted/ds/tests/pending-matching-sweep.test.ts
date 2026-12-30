import assert from 'node:assert/strict';
import test from 'node:test';
import {
  selectPriorityFeasibleBatch,
  extendableFirstTaskAgents,
} from '../src/core/priority-feasible-batch.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';

test('reverse alternating reachability matches a brute-force extension test on 128 graphs', () => {
  let seed = 98142;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 128; trial++) {
    const tasks = Array.from({ length: 1 + random(5) }, (_, i) => i);
    const agents = Array.from({ length: 1 + random(5) }, (_, i) => i);
    const matrix = tasks.map(() => agents.map(() => random(3) !== 0));
    const eligible = (t: number, a: number) => matrix[t]![a]!;
    const plan = selectPriorityFeasibleBatch(tasks, agents, agents.length, eligible);
    if (plan.selected.length === 0) continue;
    function brute(remaining: readonly number[], used: ReadonlySet<number>): boolean {
      if (remaining.length === 0) return true;
      return agents.some(
        (a) =>
          !used.has(a) &&
          eligible(remaining[0]!, a) &&
          brute(remaining.slice(1), new Set([...used, a])),
      );
    }
    const expected = agents.filter(
      (a) => eligible(plan.selected[0]!, a) && brute(plan.selected.slice(1), new Set([a])),
    );
    assert.deepEqual(
      extendableFirstTaskAgents(plan.selected, agents, plan.assignment, eligible),
      expected,
    );
  }
  assert.throws(
    () => extendableFirstTaskAgents([0, 1], [0, 1], [0, 0], () => true),
    /matching witness/,
  );
});

function fixture(budget?: number, cap?: number) {
  const scheduler = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      ...(budget === undefined ? {} : { pendingMatchingSweepMaxChecks: budget }),
      ...(cap === undefined ? {} : { maxConcurrentTasks: cap }),
    },
  });
  scheduler.registerAgent(makeAgent('scarce', ['common', 'unique']));
  scheduler.registerAgent(makeAgent('flex', ['common'], { load: 20 }));
  const first = scheduler.submitTask(makeTask('earlier flexible', 'common', 'high'));
  const second = scheduler.submitTask(makeTask('later constrained', 'unique', 'medium'));
  return { scheduler, first, second };
}
test('opt-in pending matching preserves two jointly eligible assignments whereas legacy greedy admits one', () => {
  const legacy = fixture();
  try {
    assert.equal(legacy.scheduler.reschedulePendingTasks(), 1);
    assert.equal(legacy.first.assignedAgentId, 'scarce');
    assert.equal(legacy.second.status, 'pending');
    assert.deepEqual(legacy.scheduler.checkInvariants(), []);
  } finally {
    legacy.scheduler.shutdown();
  }
  const optimized = fixture(1000);
  try {
    assert.equal(optimized.scheduler.reschedulePendingTasks(), 2);
    assert.equal(optimized.first.assignedAgentId, 'flex');
    assert.equal(optimized.second.assignedAgentId, 'scarce');
    assert.deepEqual(optimized.scheduler.checkInvariants(), []);
  } finally {
    optimized.scheduler.shutdown();
  }
});

test('capacity and ordered task admission are respected; tiny budget falls back to live greedy', () => {
  const limited = fixture(1000, 1);
  try {
    assert.equal(limited.scheduler.reschedulePendingTasks(), 1);
    assert.equal(limited.first.status, 'assigned');
    assert.equal(limited.second.status, 'pending');
    assert.deepEqual(limited.scheduler.checkInvariants(), []);
  } finally {
    limited.scheduler.shutdown();
  }
  const exhausted = fixture(1);
  try {
    assert.equal(exhausted.scheduler.reschedulePendingTasks(), 1);
    assert.equal(exhausted.first.assignedAgentId, 'scarce');
    assert.equal(exhausted.second.status, 'pending');
    assert.deepEqual(exhausted.scheduler.checkInvariants(), []);
  } finally {
    exhausted.scheduler.shutdown();
  }
  assert.throws(
    () => new QuantumScheduler({ scheduling: { pendingMatchingSweepMaxChecks: -1 } }),
    /pendingMatchingSweepMaxChecks/,
  );
});

test('live replan after synchronous registry change does not bind an obsolete planned agent', () => {
  const optimized = fixture(1000);
  try {
    optimized.scheduler.on('task_scheduled', ({ taskId }: { taskId: string }) => {
      if (taskId === optimized.first.id) {
        optimized.scheduler.unregisterAgent('scarce');
        optimized.scheduler.registerAgent(makeAgent('replacement', ['unique']));
      }
    });
    assert.equal(optimized.scheduler.reschedulePendingTasks(), 2);
    assert.equal(optimized.first.assignedAgentId, 'flex');
    assert.equal(optimized.second.assignedAgentId, 'replacement');
    assert.deepEqual(optimized.scheduler.checkInvariants(), []);
  } finally {
    optimized.scheduler.shutdown();
  }
});

test('configured quantum single-task solvers also receive only matching-extendable candidates', () => {
  for (const quantumAlgorithm of ['quantum-qaoa', 'quantum-annealing'] as const) {
    const scheduler = new QuantumScheduler({
      scheduling: { autoSchedule: false, quantumAlgorithm, pendingMatchingSweepMaxChecks: 1000 },
    });
    try {
      scheduler.registerAgent(makeAgent('scarce', ['common', 'unique']));
      scheduler.registerAgent(makeAgent('flex', ['common']));
      const first = scheduler.submitTask(makeTask('flexible', 'common', 'high'));
      const second = scheduler.submitTask(makeTask('constrained', 'unique', 'medium'));
      assert.equal(scheduler.reschedulePendingTasks(), 2);
      assert.equal(first.assignedAgentId, 'flex');
      assert.equal(second.assignedAgentId, 'scarce');
      assert.deepEqual(scheduler.checkInvariants(), []);
    } finally {
      scheduler.shutdown();
    }
  }
});

test('one graph row per task avoids spending the eligibility budget again on extension replay', () => {
  // Four real predicates establish the two-by-two graph. The second matching
  // can use its remaining single check; a repeated predicate would lose the
  // scarce agent to fallback greedy before either assignment is committed.
  const tight = fixture(5);
  try {
    assert.equal(tight.scheduler.reschedulePendingTasks(), 2);
    assert.equal(tight.first.assignedAgentId, 'flex');
    assert.equal(tight.second.assignedAgentId, 'scarce');
    assert.deepEqual(tight.scheduler.checkInvariants(), []);
  } finally {
    tight.scheduler.shutdown();
  }
});
test('cached negative and positive edges expire on each committed live replan', () => {
  const tight = fixture(5);
  try {
    tight.scheduler.on('task_scheduled', ({ taskId }: { taskId: string }) => {
      if (taskId === tight.first.id) {
        tight.scheduler.unregisterAgent('scarce');
        tight.scheduler.registerAgent(makeAgent('scarce', ['common']));
      }
    });
    assert.equal(tight.scheduler.reschedulePendingTasks(), 1);
    assert.equal(tight.first.assignedAgentId, 'flex');
    assert.equal(tight.second.status, 'pending');
    assert.deepEqual(tight.scheduler.checkInvariants(), []);
  } finally {
    tight.scheduler.shutdown();
  }
});

test('point-in-time inspection shares the exact bounded planner but never commits work', () => {
  const f = fixture(5);
  try {
    const report = f.scheduler.inspectPendingMatchingAdmission(4);
    assert.equal(report.status, 'certified');
    assert.equal(report.maximumAdmittedCount, 2);
    assert.equal(report.eligibilityChecks, 4);
    assert.deepEqual(report.extendableFirstAgentIds, ['flex']);
    assert.deepEqual(
      report.witnessAssignments?.map((x) => x.taskId),
      [f.first.id, f.second.id],
    );
    assert.equal(f.first.status, 'pending');
    assert.equal(f.second.status, 'pending');
    const exhausted = f.scheduler.inspectPendingMatchingAdmission(3);
    assert.equal(exhausted.status, 'budget-exhausted');
    assert.equal(exhausted.maximumAdmittedCount, null);
    assert.equal(exhausted.witnessAssignments, null);
    assert.deepEqual(f.scheduler.checkInvariants(), []);
    assert.equal(f.scheduler.reschedulePendingTasks(), 2);
  } finally {
    f.scheduler.shutdown();
  }
});
test('live inspector returns identifier-bound Hall deficiency for a skipped earlier pending task', () => {
  const scheduler = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    scheduler.registerAgent(makeAgent('unique', ['unique', 'common']));
    scheduler.registerAgent(makeAgent('flex', ['common']));
    const first = scheduler.submitTask(makeTask('first constrained', 'unique', 'high'));
    const rejected = scheduler.submitTask(makeTask('second constrained', 'unique', 'high'));
    const third = scheduler.submitTask(makeTask('later flexible', 'common', 'low'));
    const report = scheduler.inspectPendingMatchingAdmission(6);
    assert.equal(report.maximumAdmittedCount, 2);
    assert.deepEqual(
      report.witnessAssignments?.map((x) => x.taskId),
      [first.id, third.id],
    );
    assert.deepEqual(report.firstHallDeficiency, {
      taskIds: [first.id, rejected.id],
      neighborAgentIds: ['unique'],
    });
    assert.equal(rejected.status, 'pending');
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

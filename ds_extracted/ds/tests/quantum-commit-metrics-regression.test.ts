import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('trivial single-candidate quantum commit contributes its reported probability one', () => {
  const s = new QuantumScheduler({
    scheduling: { autoSchedule: false, quantumAlgorithm: 'quantum-qaoa' },
  });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const task = s.submitTask(makeTask('one', 'js'));
    const before = s.getQuantumMetrics();
    assert.equal(before.meanProbability, null);
    const d = s.scheduleTask(task.id)!;
    assert.equal(d.probability, 1);
    assert.equal(s.getQuantumMetrics().singleDecisions, 1);
    assert.equal(s.getQuantumMetrics().meanProbability, 1);
  } finally {
    s.shutdown();
  }
});
test('batch reservation observers see the actual committed quantum count and probability', () => {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-qaoa',
      quantum: { seed: 12, layers: 1, select: 'argmax-valid' },
    },
  });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.registerAgent(makeAgent('b', ['js']));
    const t = s.submitTask(makeTask('one', 'js'));
    const error = new Error('assignment observer');
    let seen: ReturnType<typeof s.getQuantumMetrics> | undefined;
    s.on('task_assigned', () => {
      seen = s.getQuantumMetrics();
      throw error;
    });
    assert.throws(
      () => s.scheduleBatchQuantum(),
      (e) => e === error,
    );
    const d = s.getSchedulingHistory()[0]!;
    assert.equal(t.status, 'assigned');
    assert.equal(seen?.batchAssigned, 1);
    assert.equal(seen?.meanProbability, d.probability);
    assert.equal(s.getQuantumMetrics().batchAssigned, 1);
    assert.equal(s.getQuantumMetrics().meanProbability, d.probability);
    assert.equal(
      s.getQuantumMetrics().batchRuns,
      0,
      'interrupted report is not a completed batch run',
    );
  } finally {
    s.shutdown();
  }
});
test('successful batch totals equal committed decision values rather than adding the same assignment twice', () => {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-qaoa',
      quantum: { seed: 12, layers: 1, select: 'argmax-valid' },
    },
  });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.registerAgent(makeAgent('b', ['js']));
    s.submitTask(makeTask('one', 'js'));
    s.submitTask(makeTask('two', 'js'));
    const r = s.scheduleBatchQuantum();
    assert.equal(r.assigned, 2);
    const m = s.getQuantumMetrics(),
      history = s.getSchedulingHistory();
    assert.equal(m.batchAssigned, 2);
    assert.equal(m.batchRuns, 1);
    assert.equal(m.meanProbability, history.reduce((sum, d) => sum + d.probability, 0) / 2);
  } finally {
    s.shutdown();
  }
});

test('duplicate requested task identities cannot create duplicate solver slots or partial phantom evidence', async () => {
  for (const asyncMode of [false, true]) {
    const s = new QuantumScheduler({
      scheduling: {
        autoSchedule: false,
        quantumAlgorithm: 'quantum-qaoa',
        quantum: { seed: 12, layers: 1, select: 'argmax-valid' },
      },
    });
    try {
      s.registerAgent(makeAgent('a', ['js']));
      s.registerAgent(makeAgent('b', ['js']));
      const t = s.submitTask(makeTask('one', 'js'));
      const r = asyncMode
        ? await s.scheduleBatchQuantumAsync([t.id, t.id])
        : s.scheduleBatchQuantum([t.id, t.id]);
      assert.equal(r.assigned, 1);
      assert.deepEqual(
        r.solutions.flatMap((s) => s.taskIds),
        [t.id],
      );
      assert.equal(r.optimalityEvidence?.solvedTaskSlots, 1);
      assert.equal(r.optimalityEvidence?.fullyAppliedRounds, 1);
    } finally {
      s.shutdown();
    }
  }
});

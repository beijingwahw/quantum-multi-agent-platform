import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { SchedulingDecision } from '../src/types/quantum-types.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('a committed reservation has a decision record even when assignment observer throws', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  const error = new Error('assignment observer');
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const task = s.submitTask(makeTask('one', 'js'));
    s.on('task_assigned', () => {
      throw error;
    });
    assert.throws(
      () => s.scheduleTask(task.id),
      (e) => e === error,
    );
    assert.equal(task.status, 'assigned');
    assert.equal(s.getSchedulingHistory().length, 1);
    assert.equal(s.getSystemMetrics().schedulingHistoryLength, 1);
    assert.equal(s.completeTask(task.id, true), true);
    assert.equal(s.getSystemMetrics().quantumEfficiency, 1);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('synchronous completion observes the committed decision before releasing capacity', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const task = s.submitTask(makeTask('one', 'js'));
    let atReservation: number | undefined;
    s.on('task_assigned', () => {
      atReservation = s.getSystemMetrics().schedulingHistoryLength;
      s.completeTask(task.id, true);
    });
    const decision = s.scheduleTask(task.id);
    assert.equal(atReservation, 1);
    assert.equal(decision?.taskId, task.id);
    assert.equal(s.getSystemMetrics().quantumEfficiency, 1);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('history, caller result, and each observer contain independent decision evidence', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.registerAgent(makeAgent('b', ['js']));
    const task = s.submitTask(makeTask('one', 'js'));
    let second: SchedulingDecision | undefined;
    s.on('task_scheduled', ({ decision }: { decision: SchedulingDecision }) => {
      decision.agentId = 'forged';
      decision.alternatives[0]!.probability = 999;
    });
    s.on('task_scheduled', ({ decision }: { decision: SchedulingDecision }) => {
      second = decision;
    });
    const decision = s.scheduleTask(task.id)!;
    assert.equal(decision.agentId, task.assignedAgentId);
    assert.equal(second?.agentId, task.assignedAgentId);
    assert.ok(second!.alternatives[0]!.probability <= 1);
    decision.reasoning = 'forged';
    decision.alternatives.length = 0;
    const history = s.getSchedulingHistory();
    assert.notEqual(history[0]!.reasoning, 'forged');
    assert.equal(history[0]!.alternatives.length, 1);
    history[0]!.alternatives[0]!.probability = 99;
    history[0]!.agentId = 'forged';
    assert.equal(s.getSchedulingHistory()[0]!.agentId, task.assignedAgentId);
    assert.ok(s.getSchedulingHistory()[0]!.alternatives[0]!.probability <= 1);
  } finally {
    s.shutdown();
  }
});

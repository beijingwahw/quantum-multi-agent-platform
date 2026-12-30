import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('live global-capacity reference keeps all available heterogeneous agents while enforcing spare concurrency', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 1 } });
  try {
    s.registerAgent(makeAgent('a', ['x']));
    s.registerAgent(makeAgent('b', ['y']));
    const a = s.submitTask(makeTask('A', 'x')),
      b = s.submitTask(makeTask('B', 'y')),
      c = s.submitTask(makeTask('C', 'x'));
    const r = {
      agentIds: ['a', 'b'],
      windows: [
        { taskId: a.id, start: 0, end: 3 },
        { taskId: b.id, start: 1, end: 2 },
        { taskId: c.id, start: 2, end: 3 },
      ],
      offers: [
        { taskId: a.id, agentId: 'a', value: 7 },
        { taskId: b.id, agentId: 'b', value: 8 },
        { taskId: c.id, agentId: 'a', value: 9 },
      ],
      maxStates: 1000,
      maxTransitions: 1000,
    };
    assert.throws(() => s.inspectPendingFixedIntervalAdmission(r), /spare concurrency/);
    const p = s.inspectPendingFixedIntervalGlobalCapacity(r);
    assert.equal(p.model.maxConcurrent, 1);
    assert.equal(p.certificate.certificate?.objectiveValue, '17');
    assert.equal(p.certificate.certificate?.peakConcurrent, 1);
    assert.equal(p.eligiblePairs, 3);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

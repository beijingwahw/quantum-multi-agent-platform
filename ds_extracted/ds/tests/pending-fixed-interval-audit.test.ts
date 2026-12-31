import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('live scheduler capability snapshot supports sequential fixed-window reuse without dispatch or state mutation', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 2 } });
  try {
    s.registerAgent(makeAgent('a', ['x']));
    s.registerAgent(makeAgent('b', ['y']));
    const a = s.submitTask(makeTask('A', 'x')),
      b = s.submitTask(makeTask('B', 'x')),
      c = s.submitTask(makeTask('C', 'y'));
    const r = {
      agentIds: ['a', 'b'],
      windows: [
        { taskId: a.id, start: 0, end: 2 },
        { taskId: b.id, start: 2, end: 4 },
        { taskId: c.id, start: 1, end: 4 },
      ],
      offers: [
        { taskId: a.id, agentId: 'a', value: 4 },
        { taskId: b.id, agentId: 'a', value: 5 },
        { taskId: c.id, agentId: 'b', value: 7 },
      ],
      maxStates: 10000,
      maxTransitions: 10000,
    };
    const p = s.inspectPendingFixedIntervalAdmission(r);
    assert.equal(p.certificate.status, 'certified-optimal');
    assert.equal(p.certificate.certificate?.objectiveValue, '16');
    assert.equal(p.eligibilityChecks, 6);
    assert.equal(p.eligiblePairs, 3);
    assert.deepEqual(
      p.certificate.certificate?.assignments.filter((x) => x.resource === 'a').map((x) => x.taskId),
      [a.id, b.id],
    );
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
    assert.throws(
      () => s.inspectPendingFixedIntervalAdmission({ ...r, offers: r.offers.slice(1) }),
      /Missing declared/,
    );
    assert.throws(
      () =>
        s.inspectPendingFixedIntervalAdmission({
          ...r,
          offers: [...r.offers, { taskId: a.id, agentId: 'b', value: 99 }],
        }),
      /hard eligibility/,
    );
    s.registerAgent(makeAgent('c', ['x']));
    assert.throws(
      () => s.inspectPendingFixedIntervalAdmission({ ...r, agentIds: ['a', 'b', 'c'] }),
      /spare concurrency/,
    );
  } finally {
    s.shutdown();
  }
});

test('fixed-window live inspection rejects blocked dependencies and unavailable agents', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 2 } });
  try {
    s.registerAgent(makeAgent('a', ['x']));
    s.registerAgent({ ...makeAgent('offline', ['x']), state: 'offline' });
    const parent = s.submitTask(makeTask('parent', 'x'));
    const child = s.submitTask({ ...makeTask('child', 'x'), dependencies: [parent.id] });
    const model = {
      agentIds: ['a'],
      windows: [{ taskId: parent.id, start: 0, end: 2 }],
      offers: [{ taskId: parent.id, agentId: 'a', value: 1 }],
      maxStates: 100,
      maxTransitions: 100,
    };
    assert.throws(
      () =>
        s.inspectPendingFixedIntervalAdmission({
          ...model,
          windows: [{ taskId: child.id, start: 0, end: 2 }],
          offers: [{ taskId: child.id, agentId: 'a', value: 1 }],
        }),
      /dependency-ready/,
    );
    assert.throws(
      () =>
        s.inspectPendingFixedIntervalAdmission({
          ...model,
          agentIds: ['offline'],
          offers: [{ taskId: parent.id, agentId: 'offline', value: 1 }],
        }),
      /not currently available/,
    );
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

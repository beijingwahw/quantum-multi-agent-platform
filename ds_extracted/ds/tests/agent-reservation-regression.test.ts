import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
test('unregister invalidates in-flight ownership before same-ID re-registration', () => {
  const s = new QuantumScheduler({});
  try {
    const old = makeAgent('a', ['js']);
    s.registerAgent(old);
    const first = s.submitTask(makeTask('first', 'js'));
    assert.equal(first.status, 'assigned');
    s.unregisterAgent('a');
    assert.equal(first.status, 'failed');
    const fresh = makeAgent('a', ['js']);
    s.registerAgent(fresh);
    const second = s.submitTask(makeTask('second', 'js'));
    assert.equal(second.status, 'assigned');
    assert.equal(s.completeTask(first.id, true), false);
    assert.equal(fresh.state, 'working');
    assert.equal(fresh.load, 1);
    const third = s.submitTask(makeTask('third', 'js'));
    assert.equal(third.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('external idle state update cannot supersede authoritative in-flight reservation', () => {
  const s = new QuantumScheduler({});
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const first = s.submitTask(makeTask('first', 'js'));
    s.updateAgent({ id: 'a', state: 'idle', load: 0 });
    const second = s.submitTask(makeTask('second', 'js'));
    assert.equal(second.status, 'pending');
    s.completeTask(first.id, true);
    assert.equal(second.status, 'assigned');
  } finally {
    s.shutdown();
  }
});
test('capability index cannot override a live capability mismatch', () => {
  const s = new QuantumScheduler({});
  try {
    const a = makeAgent('a', ['js']);
    s.registerAgent(a);
    a.capabilities = ['other'];
    const t = s.submitTask(makeTask('first', 'js'));
    assert.equal(t.status, 'pending');
  } finally {
    s.shutdown();
  }
});
test('QPU frozen solution cannot bind to a new registration of same identifier', async () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    const agent = makeAgent('a', ['js']);
    s.registerAgent(agent);
    const t = s.submitTask(makeTask('one', 'js'));
    const backend: QuantumBackend = {
      name: 'stale-agent',
      realHardware: false,
      isAvailable: () => true,
      solveIsing: async (h, j, n) => {
        assert.equal(n, 1);
        const spins = [-1];
        let e = h[0]! * spins[0]!;
        for (const [k, v] of j) e += v * spins[Math.floor(k / n)]! * spins[k % n]!;
        await Promise.resolve();
        s.unregisterAgent('a');
        s.registerAgent(agent); // same object and ID, different registration
        return {
          spins: [spins],
          energies: [e],
          occurrences: [1],
          solver: 'stale-agent',
          realHardware: false,
        };
      },
    };
    const r = await s.scheduleBatchQuantumQpu(backend, { numReads: 1 });
    assert.equal(r.assigned, 0);
    assert.equal(t.status, 'pending');
  } finally {
    s.shutdown();
  }
});
test('QPU with no capability-feasible tasks returns empty report before backend solve', async () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.submitTask(makeTask('no', 'rust'));
    let calls = 0;
    const backend: QuantumBackend = {
      name: 'untouched',
      realHardware: false,
      isAvailable: () => true,
      solveIsing: async () => {
        calls++;
        throw new Error('unexpected solve');
      },
    };
    const r = await s.scheduleBatchQuantumQpu(backend);
    assert.equal(r.assigned, 0);
    assert.equal(r.chunks, 0);
    assert.equal(calls, 0);
  } finally {
    s.shutdown();
  }
});
test('unregistered active agent object may be safely reused with a fresh reservation', () => {
  const s = new QuantumScheduler({});
  try {
    const a = makeAgent('a', ['js']);
    s.registerAgent(a);
    const one = s.submitTask(makeTask('one', 'js'));
    s.unregisterAgent('a');
    assert.equal(one.status, 'failed');
    assert.equal(a.state, 'idle');
    assert.equal(a.load, 0);
    s.registerAgent(a);
    const two = s.submitTask(makeTask('two', 'js'));
    assert.equal(two.status, 'assigned');
    assert.equal(a.load, 1);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});
test('reentrant scheduling retains appended pending work and live capacity', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const one = s.submitTask(makeTask('one', 'js')),
      two = s.submitTask(makeTask('two', 'js'));
    let third: ReturnType<typeof s.submitTask> | undefined;
    s.on('task_scheduled', ({ taskId }: { taskId: string }) => {
      if (taskId === one.id) {
        s.completeTask(one.id);
        third = s.submitTask(makeTask('three', 'js'));
        s.reschedulePendingTasks();
      }
    });
    s.reschedulePendingTasks();
    assert.equal(two.status, 'assigned');
    assert.equal(third?.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
    s.completeTask(two.id);
    s.reschedulePendingTasks();
    assert.equal(third?.status, 'assigned');
  } finally {
    s.shutdown();
  }
});

test('QPU evidence is invalidated by an intervening reservation and release even when the agent is idle again', async () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const first = s.submitTask(makeTask('first', 'js')),
      other = s.submitTask(makeTask('other', 'js'));
    const backend: QuantumBackend = {
      name: 'reservation-epoch',
      realHardware: false,
      isAvailable: () => true,
      solveIsing: async (h) => {
        await Promise.resolve();
        assert.ok(s.scheduleTask(other.id));
        assert.equal(s.completeTask(other.id, true), true);
        return {
          spins: [[-1]],
          energies: [-h[0]!],
          occurrences: [1],
          solver: 'reservation-epoch',
          realHardware: false,
        };
      },
    };
    const report = await s.scheduleBatchQuantumQpu(backend, { numReads: 1 });
    assert.equal(report.assigned, 0);
    assert.equal(first.status, 'pending');
    assert.equal(report.solutions[0]?.application?.fullyApplied, false);
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

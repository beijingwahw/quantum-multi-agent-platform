import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
for (const mutation of ['agent-load', 'task-priority', 'task-weight', 'task-position'] as const)
  test(`returned live object ${mutation} mutation refuses stale QPU evidence`, async () => {
    const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
    try {
      const a = makeAgent('a', ['js']);
      s.registerAgent(a);
      const t = s.submitTask(makeTask('task', 'js'));
      const backend: QuantumBackend = {
        name: 'live-model',
        realHardware: false,
        isAvailable: () => true,
        solveIsing: async (h, j, n) => {
          assert.equal(n, 1);
          const spins = [-1];
          let e = h[0]! * -1;
          for (const [k, v] of j) e += v * spins[Math.floor(k / n)]! * spins[k % n]!;
          await Promise.resolve();
          if (mutation === 'agent-load') a.load = 25;
          if (mutation === 'task-priority') t.priority = 'critical';
          if (mutation === 'task-weight') t.requirements[0]!.weight = 0;
          if (mutation === 'task-position') t.quantumState.position.x = 0.75;
          return {
            spins: [spins],
            energies: [e],
            occurrences: [1],
            solver: 'live-model',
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
test('invalid live task metadata stays pending rather than producing NaN objective evidence', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    const t = s.submitTask(makeTask('task', 'js'));
    t.requirements[0]!.weight = NaN;
    assert.equal(s.scheduleTask(t.id), null);
    assert.equal(t.status, 'pending');
    assert.equal(s.scheduleBatchQuantum().assigned, 0);
    assert.equal(s.getSchedulingHistory().length, 0);
  } finally {
    s.shutdown();
  }
});

test('malformed live task metadata cannot crash a fail-fast or retention sweep', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      failFastUnsatisfiable: true,
      pendingTimeoutMs: 0,
      sweepInterval: 5,
    },
    performance: { retentionMs: 1 },
  });
  try {
    const task = s.submitTask(makeTask('bad', 'missing'));
    task.requirements = null as unknown as typeof task.requirements;
    task.dependencies = null as unknown as typeof task.dependencies;
    assert.doesNotThrow(() => t.mock.timers.tick(10));
    assert.equal(task.status, 'pending');
  } finally {
    s.shutdown();
  }
});
test('a heartbeat-only direct mutation does not invalidate an unchanged solved objective', async () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    const a = makeAgent('a', ['js']);
    s.registerAgent(a);
    const task = s.submitTask(makeTask('task', 'js'));
    const backend: QuantumBackend = {
      name: 'heartbeat',
      realHardware: false,
      isAvailable: () => true,
      solveIsing: async (h, j, n) => {
        assert.equal(n, 1);
        const spins = [-1];
        let energy = -h[0]!;
        for (const [k, v] of j) energy += v * spins[Math.floor(k / n)]! * spins[k % n]!;
        await Promise.resolve();
        a.lastHeartbeat = new Date(123);
        return {
          spins: [spins],
          energies: [energy],
          occurrences: [1],
          solver: 'heartbeat',
          realHardware: false,
        };
      },
    };
    assert.equal((await s.scheduleBatchQuantumQpu(backend, { numReads: 1 })).assigned, 1);
    assert.equal(task.status, 'assigned');
  } finally {
    s.shutdown();
  }
});

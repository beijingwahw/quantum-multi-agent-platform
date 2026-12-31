import { test } from 'node:test';
import assert from 'node:assert/strict';
import QuantumMultiAgentPlatform from '../src/index.js';
import { makeTask } from './helpers/fixtures.js';
const make = () =>
  new QuantumMultiAgentPlatform({
    communication: { port: 0, heartbeatInterval: 10 },
    scheduling: { autoSchedule: false, pendingTimeoutMs: 10, sweepInterval: 5 },
    performance: { metricsInterval: 60000 },
  });
test('concurrent platform starts share one initialization and one system-agent generation', async () => {
  const p = make();
  try {
    await Promise.all([p.start(), p.start(), p.start()]);
    assert.equal(p.getAgents().length, 4);
    assert.equal(p.agentManager.getEntanglements().length, 3);
  } finally {
    p.dispose();
  }
});
test('stop during startup cancels the in-flight start rather than leaving a live platform', async () => {
  const p = make();
  try {
    const start = p.start();
    p.stop();
    await assert.rejects(start, /cancel|shutdown|stop/i);
    assert.equal(p.quantumBus.isStarted(), false);
    assert.equal(p.getAgents().length, 0);
  } finally {
    p.dispose();
  }
});
test('restart preserves the same system-agent IDs and restarts both time-driven services', async (t) => {
  const p = make();
  try {
    await p.start();
    const before = p.getAgents().map((a) => a.id),
      strength = p.agentManager.getEntanglements().map((e) => e.strength);
    p.stop();
    const schedulerResume = t.mock.method(p.scheduler, 'resumeSweeps');
    const heartbeatResume = t.mock.method(p.agentManager, 'resumeHeartbeats');
    await p.start();
    assert.deepEqual(
      p.getAgents().map((a) => a.id),
      before,
    );
    assert.deepEqual(
      p.agentManager.getEntanglements().map((e) => e.strength),
      strength,
    );
    assert.equal(schedulerResume.mock.callCount(), 1);
    assert.equal(heartbeatResume.mock.callCount(), 1);
    const task = p.scheduler.submitTask(makeTask('missing', 'missing'));
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(task.status, 'failed');
  } finally {
    p.dispose();
  }
});
test('pre-start dispose cancels constructor and registration timers, and forbids restart', async (t) => {
  const p = make();
  p.registerAgent({ name: 'before', type: 'developer', capabilities: [] });
  const s = t.mock.method(p.scheduler, 'shutdown'),
    a = t.mock.method(p.agentManager, 'shutdown');
  p.dispose();
  assert.equal(s.mock.callCount(), 1);
  assert.equal(a.mock.callCount(), 1);
  await assert.rejects(p.start(), /disposed/i);
});
test('startup failure unwinds partially initialized DSH and leaves platform retryable', async (t) => {
  const p = make();
  const init = t.mock.method(p.dshIntegration, 'initialize', async () => {
    throw new Error('injected initialization failure');
  });
  const shutdown = t.mock.method(p.dshIntegration, 'shutdown');
  try {
    await assert.rejects(p.start(), /injected/);
    assert.equal(p.quantumBus.isStarted(), false);
    assert.ok(shutdown.mock.callCount() >= 1);
    init.mock.restore();
    await p.start();
    assert.equal(p.getAgents().length, 4);
  } finally {
    p.dispose();
  }
});

test('throwing lifecycle observers cannot strand an actually started platform', async () => {
  const p = make();
  try {
    p.quantumBus.on('started', () => {
      throw new Error('bus observer');
    });
    p.on('started', () => {
      throw new Error('platform observer');
    });
    await p.start();
    assert.equal(p.quantumBus.isStarted(), true);
    assert.equal(p.getAgents().length, 4);
  } finally {
    p.dispose();
  }
});

test('stop during DSH initialization rejects after the outstanding stage settles and permits retry', async (t) => {
  const p = make();
  let entered!: () => void, release!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const original = p.dshIntegration.initialize.bind(p.dshIntegration);
  const init = t.mock.method(p.dshIntegration, 'initialize', async () => {
    entered();
    await gate;
    await original();
  });
  try {
    const start = p.start();
    await ready;
    p.stop();
    release();
    await assert.rejects(start, /cancel/i);
    assert.equal(p.quantumBus.isStarted(), false);
    assert.equal(p.dshIntegration.getMetrics().isInitialized, false);
    assert.equal(p.getAgents().length, 0);
    init.mock.restore();
    await p.start();
    assert.equal(p.getAgents().length, 4);
  } finally {
    release();
    p.dispose();
  }
});

test('failure after system registration rolls back only this startup generation', async (t) => {
  const p = make();
  const user = p.registerAgent({ name: 'user', type: 'custom', capabilities: [] });
  const interval = p.config.performance.metricsInterval;
  const original = p.dshIntegration.initialize.bind(p.dshIntegration);
  const initialize = t.mock.method(p.dshIntegration, 'initialize', async () => {
    await original();
    p.config.performance.metricsInterval = 0;
  });
  try {
    await assert.rejects(p.start(), /metrics interval/);
    assert.deepEqual(
      p.getAgents().map((a) => a.id),
      [user.id],
    );
    assert.deepEqual(
      p.scheduler.getAgents().map((a) => a.id),
      [user.id],
    );
    assert.equal(p.agentManager.getEntanglements().length, 0);
    assert.equal(p.quantumBus.isStarted(), false);
    p.config.performance.metricsInterval = interval;
    initialize.mock.restore();
    await p.start();
    assert.equal(p.getAgents().length, 5);
    assert.equal(p.agentManager.getEntanglements().length, 3);
  } finally {
    p.dispose();
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('live higher-order guarded logical compilation independently replays signed Walsh gates on actual eligible graph', () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false, maxConcurrentTasks: 2 } });
  try {
    const agents = ['a', 'b', 'c'];
    for (const id of agents) s.registerAgent(makeAgent(id, [id]));
    const tasks = agents.map((id) => s.submitTask(makeTask(id, id)));
    const r = {
      agentIds: agents,
      windows: tasks.map((t) => ({ taskId: t.id, start: 0, end: 2 })),
      offers: tasks.map((t, i) => ({ taskId: t.id, agentId: agents[i]!, value: i + 1 })),
      maxStates: 1000,
      maxTransitions: 1000,
      maxPairChecks: 1000,
      maxConflicts: 1000,
      maxExpandedVariables: 20,
      maxExpandedTerms: 1000,
      maxBuildWork: 10000,
      maxBaseReplayWork: 1000,
      maxPolynomialReplayWork: 1000,
      order: [1, 2, 0],
      maxSweepWork: 100000,
      maxWalshWork: 100000,
      maxLogicalGates: 1000,
      maxGateReplayWork: 1000,
    };
    const p = s.inspectPendingFixedIntervalGlobalGuardedLogical(r);
    assert.equal(p.certificate.status, 'compiled-exact');
    assert.equal(p.replay.status, 'verified-exact-logical');
    assert.equal(p.replay.certificate?.logicalGateCount, 30);
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

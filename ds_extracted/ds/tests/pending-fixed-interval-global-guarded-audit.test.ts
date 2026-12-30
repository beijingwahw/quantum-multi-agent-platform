import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('live higher-order guarded mixer respects actual global concurrency when available pool is larger', () => {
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
    };
    const p = s.inspectPendingFixedIntervalGlobalGuardedSweep(r);
    assert.equal(p.certificate.status, 'certified-exact');
    assert.equal(p.certificate.certificate?.maxConcurrent, 2);
    assert.equal(p.certificate.certificate?.variables, 3);
    assert.equal(p.certificate.certificate?.feasibleStates, 7);
    assert.equal(p.certificate.certificate?.optimalProbabilityNumerator, '2');
    assert.equal(p.certificate.certificate?.denominator, '8');
    assert.ok(s.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

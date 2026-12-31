import { test } from 'node:test';
import assert from 'node:assert/strict';
import QuantumMultiAgentPlatform from '../src/index.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
import { makeTask } from './helpers/fixtures.js';
const makePlatform = (autoSchedule = true) =>
  new QuantumMultiAgentPlatform({ communication: { port: 0 }, scheduling: { autoSchedule } });
const register = (p: QuantumMultiAgentPlatform, capabilities = ['js']) =>
  p.registerAgent({ name: 'a', type: 'developer', capabilities });
function cleanup(p: QuantumMultiAgentPlatform) {
  p.agentManager.shutdown();
  p.scheduler.shutdown();
  p.quantumBus.shutdown();
  p.dshIntegration.shutdown();
}
test('platform manager capability update reindexes immediate dispatch and releases pending work', () => {
  const p = makePlatform();
  try {
    const a = register(p);
    const t = p.scheduler.submitTask(makeTask('pending', 'rust'));
    assert.equal(t.status, 'pending');
    p.agentManager.updateAgent(a.id, { capabilities: ['rust'] });
    assert.equal(t.status, 'assigned');
    p.completeTask(t.id);
    const next = p.scheduler.submitTask(makeTask('new', 'rust'));
    assert.equal(next.status, 'assigned');
  } finally {
    cleanup(p);
  }
});
test('platform heartbeat makes a newly available agent visible to the pending scheduler', () => {
  const p = makePlatform();
  try {
    const a = register(p);
    p.agentManager.setAgentState(a.id, 'offline');
    const t = p.scheduler.submitTask(makeTask('pending', 'js'));
    assert.equal(t.status, 'pending');
    p.agentManager.heartbeat(a.id);
    assert.equal(t.status, 'assigned');
    assert.equal(a.state, 'working');
  } finally {
    cleanup(p);
  }
});
test('scheduler update preserves shared registry object, including reserved load and completion', () => {
  const p = makePlatform();
  try {
    const a = register(p);
    p.scheduler.updateAgent({ id: a.id, load: 10 });
    assert.equal(p.scheduler.getAgents()[0], a);
    assert.equal(p.agentManager.getAgent(a.id)!.load, 10);
    const t = p.scheduler.submitTask(makeTask('task', 'js'));
    assert.equal(a.load, 11);
    p.completeTask(t.id);
    assert.equal(a.load, 10);
  } finally {
    cleanup(p);
  }
});
for (const mutate of ['load', 'state', 'entanglement', 'remove-entanglement'] as const)
  test(`actual QPU application rejects manager ${mutate} mutation while awaiting`, async () => {
    const p = makePlatform(false);
    try {
      const a = register(p),
        b = register(p, ['other']);
      if (mutate === 'remove-entanglement') p.agentManager.createEntanglement(a.id, b.id);
      const t = p.scheduler.submitTask(makeTask('task', 'js'));
      const backend: QuantumBackend = {
        name: 'manager-mutation',
        realHardware: false,
        isAvailable: () => true,
        solveIsing: async (h, j, n) => {
          assert.equal(n, 2);
          const spins = [-1, 1];
          let e = h[0]! * spins[0]! + h[1]! * spins[1]!;
          for (const [k, v] of j) e += v * spins[Math.floor(k / n)]! * spins[k % n]!;
          await Promise.resolve();
          if (mutate === 'load') p.agentManager.updateAgent(a.id, { load: 20 });
          if (mutate === 'state') {
            p.agentManager.setAgentState(a.id, 'offline');
            p.agentManager.heartbeat(a.id);
          }
          if (mutate === 'entanglement') p.agentManager.createEntanglement(a.id, b.id);
          if (mutate === 'remove-entanglement') p.agentManager.removeEntanglements(a.id);
          return {
            spins: [spins],
            energies: [e],
            occurrences: [1],
            solver: 'manager-mutation',
            realHardware: false,
          };
        },
      };
      const report = await p.scheduler.scheduleBatchQuantumQpu(backend, { numReads: 1 });
      assert.equal(report.assigned, 0, mutate);
      assert.equal(t.status, 'pending');
    } finally {
      cleanup(p);
    }
  });

test('external manager idle update cannot publish a reserved shared agent as available', () => {
  const p = makePlatform();
  try {
    const a = register(p);
    const first = p.scheduler.submitTask(makeTask('first', 'js'));
    assert.equal(first.status, 'assigned');
    p.agentManager.updateAgent(a.id, { load: 0, state: 'idle' });
    assert.equal(a.state, 'working');
    assert.equal(a.load, 1);
    assert.equal(p.agentManager.getAvailableAgents().length, 0);
    const next = p.scheduler.submitTask(makeTask('second', 'js'));
    assert.equal(next.status, 'pending');
    p.completeTask(first.id);
    assert.equal(next.status, 'assigned');
    assert.deepEqual(p.scheduler.checkInvariants(), []);
  } finally {
    cleanup(p);
  }
});

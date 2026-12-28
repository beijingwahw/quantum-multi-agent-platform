import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentManager } from '../src/core/agent-manager.js';
import type { Agent, AgentState } from '../src/types/quantum-types.js';
const make = (m: AgentManager, name = 'a') =>
  m.registerAgent({ name, type: 'developer', capabilities: ['js'] });
test('runtime id injection cannot sever registry and heartbeat identity', () => {
  const m = new AgentManager();
  try {
    const a = make(m);
    const original = a.id;
    assert.equal(m.updateAgent(original, { id: 'different' } as Partial<Agent>), false);
    assert.equal(a.id, original);
    assert.equal(m.getAgent(original), a);
    assert.equal(m.unregisterAgent(original), true);
  } finally {
    m.shutdown();
  }
});
test('nonfinite and signed deltas do not poison or reverse the load counter', () => {
  const m = new AgentManager();
  try {
    const a = make(m);
    for (const delta of [NaN, Infinity, -1]) {
      assert.equal(m.increaseLoad(a.id, delta), false);
      assert.equal(m.decreaseLoad(a.id, delta), false);
      assert.equal(a.load, 0);
    }
    assert.equal(m.updateAgent(a.id, { state: 'invalid' as AgentState }), false);
    assert.equal(m.setAgentState(a.id, 'invalid' as AgentState), false);
    assert.equal(a.state, 'idle');
  } finally {
    m.shutdown();
  }
});
test('explicit offline state is immediate health evidence and load changes cannot revive it', () => {
  const m = new AgentManager({ monotonicClock: () => 0 });
  try {
    const a = make(m);
    m.setAgentState(a.id, 'offline');
    assert.equal(m.checkSystemHealth().offlineAgents, 1);
    assert.equal(m.checkSystemHealth().systemHealth, 0);
    m.increaseLoad(a.id, 90);
    assert.equal(a.state, 'offline');
    assert.equal(m.checkSystemHealth().offlineAgents, 1);
    m.heartbeat(a.id);
    assert.equal(a.state, 'overloaded');
  } finally {
    m.shutdown();
  }
});
test('registration owns metadata and never prepopulates an uncreated entanglement edge', () => {
  const m = new AgentManager();
  try {
    const caps = ['js'],
      pos = { x: 0, y: 1, z: 2 },
      targets = ['missing'];
    const a = m.registerAgent({
      name: 'a',
      type: 'developer',
      capabilities: caps,
      position: pos,
      entanglementTargets: targets,
    });
    caps.push('rust');
    pos.x = 999;
    targets.push('foreign');
    assert.deepEqual(a.capabilities, ['js']);
    assert.equal(a.position.x, 0);
    assert.deepEqual(a.quantumEntanglement, []);
    assert.equal(m.createEntanglement(a.id, a.id), false);
    assert.deepEqual(m.getEntanglements(), []);
  } finally {
    m.shutdown();
  }
});
test('unsafe timer configuration and invalid runtime registration are rejected before side effects', () => {
  for (const heartbeatInterval of [0, NaN, 2 ** 31])
    assert.throws(() => new AgentManager({ communication: { heartbeatInterval } }), /heartbeat/);
  for (const overloadThreshold of [NaN, -1, 101])
    assert.throws(() => new AgentManager({ overloadThreshold }), /threshold/i);
  const m = new AgentManager();
  try {
    assert.throws(
      () =>
        m.registerAgent({ name: 'x', type: 'developer', capabilities: [1 as unknown as string] }),
      /capabilit/i,
    );
    assert.deepEqual(m.getAgents(), []);
  } finally {
    m.shutdown();
  }
});

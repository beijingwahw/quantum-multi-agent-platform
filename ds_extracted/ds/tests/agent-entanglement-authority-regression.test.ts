import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentManager } from '../src/core/agent-manager.js';
import type { QuantumEntanglement } from '../src/types/quantum-types.js';
const create = (m: AgentManager, name: string) =>
  m.registerAgent({ name, type: 'developer', capabilities: ['js'] });

test('unregister removes graph authority before notifying reentrant observers', () => {
  const m = new AgentManager();
  try {
    const a = create(m, 'a'),
      b = create(m, 'b'),
      c = create(m, 'c');
    m.createEntanglement(a.id, b.id);
    let attempted: boolean | undefined;
    m.on('agent_models_changed', () => {
      attempted = m.createEntanglement(a.id, c.id);
    });
    assert.equal(m.unregisterAgent(a.id), true);
    assert.equal(attempted, false);
    assert.deepEqual(m.getEntanglements(), []);
    assert.deepEqual(b.quantumEntanglement, []);
    assert.deepEqual(c.quantumEntanglement, []);
  } finally {
    m.shutdown();
  }
});

test('entanglement observer and getter snapshots cannot sever graph indexes or alter strengths', () => {
  const m = new AgentManager();
  try {
    const a = create(m, 'a'),
      b = create(m, 'b');
    let second: QuantumEntanglement | undefined;
    m.on('entanglement_created', (e: QuantumEntanglement) => {
      e.agentId1 = 'forged';
      e.id = 'forged';
      e.strength = NaN;
      e.sharedResources.push('forged');
      e.lastInteraction.setTime(0);
      throw new Error('observer');
    });
    m.on('entanglement_created', (e: QuantumEntanglement) => {
      second = e;
    });
    assert.equal(m.createEntanglement(a.id, b.id), true);
    assert.equal(second?.agentId1, a.id);
    const e = m.getEntanglements(a.id)[0]!;
    assert.equal(e.strength, 0.1);
    assert.equal(e.sharedResources.length, 0);
    assert.ok(e.lastInteraction.getTime() > 0);
    e.agentId2 = 'forged';
    e.strength = NaN;
    e.sharedResources.push('forged');
    assert.equal(m.createEntanglement(a.id, b.id), true);
    assert.equal(m.getEntanglements(a.id)[0]!.strength, 0.2);
    assert.equal(m.unregisterAgent(b.id), true);
    assert.deepEqual(m.getEntanglements(), []);
    assert.deepEqual(a.quantumEntanglement, []);
  } finally {
    m.shutdown();
  }
});

test('model-change listeners observe independent committed ID sets', () => {
  const m = new AgentManager();
  try {
    const a = create(m, 'a'),
      b = create(m, 'b');
    m.createEntanglement(a.id, b.id);
    let ids: string[] = [];
    m.on('agent_models_changed', (changed: string[]) => {
      changed.length = 0;
      throw new Error('observer');
    });
    m.on('agent_models_changed', (changed: string[]) => {
      ids = changed;
    });
    m.removeEntanglements(a.id);
    assert.deepEqual(new Set(ids), new Set([a.id, b.id]));
    assert.deepEqual(m.getEntanglements(), []);
  } finally {
    m.shutdown();
  }
});

test('reentrant removal during initial edge notification cannot advertise a ghost registration', () => {
  const m = new AgentManager();
  try {
    const target = create(m, 'target');
    const registrations: string[] = [];
    m.on('agent_registered', (a: { id: string }) => registrations.push(a.id));
    m.on('entanglement_created', (e: QuantumEntanglement) => {
      m.unregisterAgent(e.agentId1);
    });
    const removed = m.registerAgent({
      name: 'removed',
      type: 'developer',
      capabilities: ['js'],
      entanglementTargets: [target.id],
    });
    assert.equal(m.getAgent(removed.id), undefined);
    assert.deepEqual(registrations, []);
    assert.deepEqual(m.getEntanglements(), []);
  } finally {
    m.shutdown();
  }
});

test('reentrant strengthening does not rewrite an earlier creation event', () => {
  const m = new AgentManager();
  try {
    const a = create(m, 'a'),
      b = create(m, 'b');
    let observed: number | undefined;
    m.on('entanglement_created', () => {
      m.createEntanglement(a.id, b.id);
    });
    m.on('entanglement_created', (e: QuantumEntanglement) => {
      observed = e.strength;
    });
    m.createEntanglement(a.id, b.id);
    assert.equal(observed, 0.1);
    assert.equal(m.getEntanglements()[0]!.strength, 0.2);
  } finally {
    m.shutdown();
  }
});

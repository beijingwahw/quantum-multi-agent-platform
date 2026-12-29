import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { CompoundBrain, type CompoundAssignment } from '../src/core/compound-brain.js';
const spec = () => ({
  id: 'a',
  capabilities: ['api'],
  trueCost: 1,
  trueQuality: { api: 0.8 },
  credentialQuality: { api: 0.8 },
  capacity: 2,
});
const brain = () =>
  new CompoundBrain({ defaultTaskValue: 10, pendingBacklogWarnAt: 1 }).registerAgent(spec(), 1);
test('allocated observer cannot erase returned task IDs or falsify the payment report', () => {
  const b = brain();
  b.on(
    'allocated',
    (e: { assignments: CompoundAssignment[]; payments: Record<string, number> }) => {
      e.assignments[0]!.taskId = 'forged';
      e.assignments.length = 0;
      e.payments.a = -999;
    },
  );
  const a = b.allocateBatch([{ capability: 'api', value: 10 }]);
  assert.equal(a.assignments.length, 1);
  assert.ok(a.payments.a! >= 0);
  assert.equal(a.assignments[0]!.payment, a.payments.a);
  assert.equal(b.settle(a.assignments[0]!.taskId, true), true);
  assert.equal(b.getState().pendingBacklog.count, 0);
});
test('registration and public state capability views do not alias admitted identity and credentials', () => {
  const s = spec(),
    b = new CompoundBrain().registerAgent(s, 1);
  const state = b.getState();
  state.agents[0]!.capabilities.length = 0;
  s.id = 'forged';
  s.trueCost = 999;
  s.trueQuality.api = 0;
  s.credentialQuality.api = 0;
  const alloc = b.allocateBatch([{ capability: 'api', value: 10 }]);
  assert.equal(alloc.assignments[0]?.agentId, 'a');
  assert.ok(alloc.assignments[0].estQuality > 0.5);
  assert.equal(b.settle(alloc.assignments[0].taskId, true), true);
  assert.equal(b.getState().netWelfare, 9);
});
test('compound backlog ages follow elapsed time, not a wall clock adjustment', (t) => {
  let wall = 1000,
    elapsed = 10;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const b = brain(),
    a = b.allocateBatch([{ capability: 'api', value: 10 }]);
  assert.equal(a.assignments.length, 1);
  wall -= 5000;
  elapsed += 17;
  assert.equal(b.getState().pendingBacklog.oldestAgeMs, 17);
  wall += 50000;
  elapsed += 3;
  assert.equal(b.getState().pendingBacklog.oldestAgeMs, 20);
});

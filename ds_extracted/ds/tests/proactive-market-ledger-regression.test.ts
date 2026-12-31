import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { GrowthSchedulerBrain } from '../src/proactive-intelligence/brain.js';
import { BayesianHireBrain } from '../src/proactive-intelligence/bayesian-hire-brain.js';
const growth = () =>
  new GrowthSchedulerBrain({ staleTaskTtlMs: 100 }).registerAgent({
    id: 'a',
    capabilities: ['x'],
    trueCost: 1,
    trueQuality: { x: 0.8 },
  });
test('growth brain and scheduler share one configured TTL ledger; stale settlement returns false', (t) => {
  let wall = 1000,
    elapsed = 100;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const b = growth(),
    a = b.submitTask('x')!;
  elapsed += 101;
  const live = b.submitTask('x')!;
  assert.equal(b.getState().openTasks, 1);
  assert.equal(b.settleTask(a.taskId, true), false);
  wall += 10_000_000;
  elapsed += 10;
  assert.equal(b.settleTask(live.taskId, true), true);
  assert.equal(b.getState().settledCount, 1);
});
test('growth brain wall clock jumps cannot expire live tasks or diverge its count', (t) => {
  let wall = 1000,
    elapsed = 100;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const b = growth(),
    a = b.submitTask('x')!;
  wall += 10_000_000;
  elapsed += 20;
  assert.equal(b.getState().openTasks, 1);
  assert.equal(b.settleTask(a.taskId, true), true);
});
test('Bayesian hire brain uses monotonic TTL and snapshots admitted labels/cost with own credential lookup', (t) => {
  let wall = 1000,
    elapsed = 100;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const spec = { id: 'a', capabilities: ['constructor'], trueCost: 1, credentialQuality: {} };
  const b = new BayesianHireBrain({ policy: 'greedy', staleTaskTtlMs: 100 }).registerAgent(spec);
  spec.id = 'forged';
  spec.trueCost = 999;
  spec.capabilities.length = 0;
  const a = b.submitTask('constructor')!;
  assert.ok(a);
  assert.equal(a.winnerId, 'a');
  wall += 10_000_000;
  elapsed += 20;
  assert.equal(b.settleTask(a.taskId, true), true);
  assert.equal(b.getState().netWelfare, 9);
  const stale = b.submitTask('constructor')!;
  wall -= 20_000_000;
  elapsed += 101;
  assert.equal(b.getState().openTasks, 0);
  assert.equal(b.settleTask(stale.taskId, true), false);
});
test('Bayesian hire wall-clock jumps and mutable registration are independent of authoritative settlement', (t) => {
  let wall = 1000,
    elapsed = 100;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const spec = { id: 'a', capabilities: ['x'], trueCost: 1, credentialQuality: { x: 0.8 } };
  const b = new BayesianHireBrain({ policy: 'greedy', staleTaskTtlMs: 100 }).registerAgent(spec);
  const live = b.submitTask('x')!;
  wall += 10_000_000;
  elapsed += 20;
  assert.equal(b.settleTask(live.taskId, true), true);
  spec.id = 'forged';
  spec.trueCost = 999;
  const next = b.submitTask('x')!;
  assert.equal(next.winnerId, 'a');
  assert.equal(b.settleTask(next.taskId, true), true);
  assert.equal(b.getState().netWelfare, 18);
});
test('shared growth TTL equality is admitted and malformed outcomes cannot erase the ledger', (t) => {
  let elapsed = 100;
  t.mock.method(performance, 'now', () => elapsed);
  const b = growth(),
    a = b.submitTask('x')!;
  elapsed += 100;
  assert.equal(b.getState().openTasks, 1);
  assert.throws(() => b.settleTask(a.taskId, 'false' as unknown as boolean), /Boolean/);
  assert.equal(b.getState().openTasks, 1);
  assert.equal(b.settleTask(a.taskId, false), true);
  assert.equal(b.getState().openTasks, 0);
  assert.throws(() => new GrowthSchedulerBrain({ staleTaskTtlMs: NaN }), /TTL/);
});

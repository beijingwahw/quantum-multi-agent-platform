import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BatchVCGScheduler, type BatchAllocation } from '../src/core/batch-vcg-scheduler.js';
const make = (id: string, cost: number) => ({
  id,
  capabilities: ['x', 'y'],
  trueCost: cost,
  trueQuality: { x: 0.8, y: 0.8 },
  capacity: 2,
});
const scheduler = () => new BatchVCGScheduler().register(make('a', 1)).register(make('b', 2));
test('every real allocation path preserves authoritative settlement against returned-report mutation', () => {
  const paths: Array<(s: BatchVCGScheduler) => BatchAllocation> = [
    (s) => s.allocateBatch(['x', 'x']),
    (s) => s.allocateBatch(['x', 'x'], { budget: 3 }),
    (s) => s.allocateBatch(['x', 'x'], { budget: 3, lambdaSolver: 'secant' }),
    (s) => s.allocateAffineBatch(['x', 'x'], { lambda: 0, mu: 1 }),
  ];
  for (const allocate of paths) {
    const s = scheduler(),
      a = allocate(s);
    assert.equal(a.assignments.length, 2);
    const results = a.assignments.map((x) => ({ taskId: x.taskId, success: true })),
      payment = a.payments.a!;
    a.assignments[0]!.capability = 'y';
    a.assignments[1]!.taskId = 'forged';
    a.payments.a = -999;
    s.settleBatch(results);
    const winner = s.getSnapshot().find((x) => x.id === 'a')!;
    assert.equal(winner.attempts.x, 2);
    assert.equal(winner.attempts.y, undefined);
    assert.ok(Math.abs(winner.profit - (payment - 2)) < 0.011);
    assert.equal(s.getSettledCount(), 2);
    assert.equal(s.getWindowSuccessRate(0, 2), 1);
  }
});
test('invalid settlement outcomes are rejected atomically and simulation counts only once', () => {
  const s = scheduler(),
    a = s.allocateBatch(['x', 'x']);
  assert.throws(
    () =>
      s.settleBatch([
        { taskId: a.assignments[0]!.taskId, success: true },
        { taskId: a.assignments[1]!.taskId, success: 'false' as unknown as boolean },
      ]),
    /Boolean/,
  );
  assert.equal(s.getSettledCount(), 0);
  assert.equal(s.getSnapshot()[0]!.attempts.x, undefined);
  s.settleBatch(a.assignments.map((x) => ({ taskId: x.taskId, success: false })));
  assert.equal(s.getSettledCount(), 2);
  assert.equal(s.getWindowSuccessRate(0, 2), 0);
  const sim = s.simulateBatch(['x']);
  assert.equal(s.getSettledCount(), 2 + sim.settlements.length);
});
test('external registration changes cannot rewrite admitted VCG identity or cost', () => {
  const spec = make('a', 1),
    s = new BatchVCGScheduler().register(spec);
  spec.id = 'forged';
  spec.capabilities.length = 0;
  spec.trueCost = 999;
  const result = s.simulateBatch(['x']);
  assert.equal(result.settlements.length, 1);
  assert.equal(result.settlements[0]!.agentId, 'a');
  assert.equal(result.settlements[0]!.actualCost, 1);
});
test('misreport evidence uses zero markup as truthful baseline even when the admitted bid is strategic', () => {
  const makeMarket = () =>
    new BatchVCGScheduler().register({ ...make('a', 1), bidMarkup: 5 }).register(make('b', 2));
  const s = makeMarket(),
    original = s.allocateBatch(['x']);
  assert.equal(original.assignments[0]!.agentId, 'b');
  const r = s.measureMisreportGain(['x'], 'a', [0, 0.5, 5]);
  assert.equal(r.maxGain, 0);
  assert.equal(r.bestMarkup, 0);
  assert.equal(r.details[0]!.markup, 0);
  assert.ok(r.details[0]!.utility > 0);
  assert.doesNotThrow(() =>
    s.settleBatch(original.assignments.map((a) => ({ taskId: a.taskId, success: true }))),
  );
  assert.equal(
    s.allocateBatch(['x']).assignments[0]!.agentId,
    'b',
    'original strategic bid must remain admitted after experiment',
  );
  const legacy = makeMarket().measureMisreportGain(['x'], 'a', [0], { baseline: 'registered' });
  assert.ok(legacy.maxGain > 0);
  assert.equal(legacy.truthfulBaseline, false);
});

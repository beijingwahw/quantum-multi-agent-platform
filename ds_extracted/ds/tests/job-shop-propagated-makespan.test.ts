import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizePropagatedJobShopMakespan } from '../src/research/job-shop-propagated-makespan.js';
import { validateJobShopSchedule, type JobShopOperation } from '../src/core/job-shop-windows.js';
// Public Fisher–Thompson OR-Library ft06 fixture, same as exact reference.
const ft06 = [
  [2, 1, 0, 3, 1, 6, 3, 7, 5, 3, 4, 6],
  [1, 8, 2, 5, 4, 10, 5, 10, 0, 10, 3, 4],
  [2, 5, 3, 4, 5, 8, 0, 9, 1, 1, 4, 7],
  [1, 5, 0, 5, 2, 5, 3, 3, 4, 8, 5, 9],
  [2, 9, 1, 3, 4, 5, 5, 4, 0, 3, 3, 1],
  [1, 3, 3, 3, 5, 9, 0, 10, 4, 4, 2, 1],
];
const operations: JobShopOperation[] = ft06.flatMap((row, j) =>
  Array.from({ length: 6 }, (_, i) => ({
    id: j + ':' + i,
    resource: String(row[2 * i]),
    duration: row[2 * i + 1]!,
    after: i === 0 ? [] : [j + ':' + (i - 1)],
  })),
);
const witness = new Map<string, number>();
let t = 0;
for (const op of operations) {
  witness.set(op.id, t);
  t += op.duration;
}
test('sound propagated exact makespan bisection certifies public ft06 optimum and preserves original feasible witness on exhaustion', () => {
  const e = optimizePropagatedJobShopMakespan({
    operations,
    initial: witness,
    maxPropagationWork: 10000000,
    maxNodes: 12000,
    maxHorizonChecks: 20,
  });
  assert.equal(e.status, 'certified-optimal');
  assert.equal(e.certificate.makespan, 55);
  assert.equal(e.certificate.lowerBound, 55);
  assert.equal(validateJobShopSchedule(operations, e.certificate.starts, 55), 55);
  assert.ok(e.certificate.checks.length > 0);
  assert.ok(e.certificate.propagationWork > 0);
  const partial = optimizePropagatedJobShopMakespan({
    operations,
    initial: witness,
    maxPropagationWork: 1,
    maxNodes: 1,
    maxHorizonChecks: 20,
  });
  assert.equal(partial.status, 'budget-exhausted');
  assert.ok(partial.certificate.lowerBound <= 55);
  assert.ok(partial.certificate.makespan >= 55);
  assert.equal(
    validateJobShopSchedule(operations, partial.certificate.starts, partial.certificate.makespan),
    partial.certificate.makespan,
  );
});
test('independent verification of each propagated horizon preserves ft06 optimum and withholds under separate replay cap', () => {
  const r = {
    operations,
    initial: witness,
    maxPropagationWork: 10000000,
    maxNodes: 12000,
    maxHorizonChecks: 20,
    maxIndependentReplayWork: 2000000,
  };
  const e = optimizePropagatedJobShopMakespan(r);
  assert.equal(e.status, 'certified-optimal');
  assert.equal(e.certificate.makespan, 55);
  assert.equal(e.certificate.independentPropagationReplayRequired, true);
  assert.ok(e.certificate.checks.every((c) => c.replayStatus?.startsWith('verified-')));
  const partial = optimizePropagatedJobShopMakespan({ ...r, maxIndependentReplayWork: 1 });
  assert.equal(partial.status, 'budget-exhausted');
  assert.ok(partial.certificate.lowerBound <= 55);
  assert.ok(partial.certificate.makespan >= 55);
  assert.ok(partial.certificate.checks.some((c) => c.outcome === 'independent-replay-withheld'));
});

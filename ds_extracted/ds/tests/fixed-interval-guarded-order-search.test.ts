import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeFixedIntervalGuardedOrder } from '../src/research/fixed-interval-guarded-order-search.js';
import { certifyFixedIntervalGuardedSweep } from '../src/research/fixed-interval-guarded-sweep.js';
const r = {
  resources: ['a'],
  tasks: [
    { id: 'A', start: 0, end: 3, eligible: [{ resource: 'a', value: 4 }] },
    { id: 'B', start: 1, end: 3, eligible: [{ resource: 'a', value: 7 }] },
  ],
  order: [0, 1],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxStateWork: 10000,
  maxStates: 100,
  maxTransitions: 100,
  maxOrderNodes: 10000,
  maxOrderWork: 100000,
};
test('exact guarded order upper-bound search finds twice the baseline optimal probability', () => {
  const p = optimizeFixedIntervalGuardedOrder(r);
  assert.equal(p.status, 'certified-optimal-order');
  assert.equal(p.certificate?.baselineOptimalProbabilityNumerator, '1');
  assert.equal(p.certificate?.selectedOptimalProbabilityNumerator, '2');
  assert.deepEqual(p.certificate?.selectedOrder, [1, 0]);
  assert.equal(optimizeFixedIntervalGuardedOrder({ ...r, maxOrderNodes: 1 }).certificate, null);
});
test('exact order search agrees with full independent permutation census including degenerate optima', () => {
  const tasks = [
    {
      id: 'A',
      start: 0,
      end: 3,
      eligible: [
        { resource: 'a', value: 4 },
        { resource: 'b', value: 4 },
      ],
    },
    {
      id: 'B',
      start: 1,
      end: 3,
      eligible: [
        { resource: 'a', value: 4 },
        { resource: 'b', value: 4 },
      ],
    },
    { id: 'C', start: 3, end: 4, eligible: [{ resource: 'a', value: 1 }] },
  ];
  const request = {
    ...r,
    resources: ['a', 'b'],
    tasks,
    order: [0, 1, 2, 3, 4],
    maxStates: 10000,
    maxTransitions: 10000,
  };
  let best = 0n;
  function visit(order: number[], remaining: number[]) {
    if (!remaining.length) {
      const x = BigInt(
        certifyFixedIntervalGuardedSweep({ ...request, order }).certificate!
          .optimalProbabilityNumerator,
      );
      if (x > best) best = x;
      return;
    }
    for (const i of remaining)
      visit(
        [...order, i],
        remaining.filter((j) => j !== i),
      );
  }
  visit([], request.order);
  const result = optimizeFixedIntervalGuardedOrder(request);
  assert.equal(result.status, 'certified-optimal-order');
  assert.equal(result.certificate?.optimalTargets, 2);
  assert.equal(result.certificate?.selectedOptimalProbabilityNumerator, best.toString());
});

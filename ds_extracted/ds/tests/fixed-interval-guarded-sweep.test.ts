import assert from 'node:assert/strict';
import { test } from 'node:test';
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
};
test('ordered guarded fair sweep has exactly normalized feasible mass and order-dependent optimum probability', () => {
  const a = certifyFixedIntervalGuardedSweep(r).certificate!,
    b = certifyFixedIntervalGuardedSweep({ ...r, order: [1, 0] }).certificate!;
  assert.equal(a.denominator, '4');
  assert.equal(a.feasibleProbabilityNumerator, '4');
  assert.equal(a.optimum, '7');
  assert.equal(a.optimalProbabilityNumerator, '1');
  assert.equal(b.optimalProbabilityNumerator, '2');
  assert.deepEqual(
    a.populations.map((x) => [x.mask, x.probabilityNumerator]),
    [
      [0, '1'],
      [1, '2'],
      [2, '1'],
    ],
  );
  assert.equal(a.expectedWelfareNumerator, '15');
  assert.equal(b.expectedWelfareNumerator, '18');
  assert.throws(() => certifyFixedIntervalGuardedSweep({ ...r, order: [0, 0] }), /order/);
  assert.equal(certifyFixedIntervalGuardedSweep({ ...r, maxStateWork: 1 }).certificate, null);
});
test('three-resource heterogeneous guarded sweep includes every feasible assignment at positive exact probability', () => {
  const tasks = [
    {
      id: 'T1',
      start: 0,
      end: 3,
      eligible: [
        { resource: 'a', value: 4 },
        { resource: 'b', value: 3 },
      ],
    },
    {
      id: 'T2',
      start: 1,
      end: 4,
      eligible: [
        { resource: 'a', value: 5 },
        { resource: 'c', value: 4 },
      ],
    },
    { id: 'T3', start: 3, end: 4, eligible: [{ resource: 'a', value: -2 }] },
  ];
  const a = certifyFixedIntervalGuardedSweep({
    ...r,
    resources: ['a', 'b', 'c'],
    tasks,
    order: [4, 2, 0, 3, 1],
    maxStates: 10000,
    maxTransitions: 10000,
  }).certificate!;
  assert.equal(a.denominator, '32');
  assert.equal(a.feasibleProbabilityNumerator, '32');
  assert.equal(a.optimum, '8');
  assert.ok(a.populations.every((p) => BigInt(p.probabilityNumerator) > 0n));
});

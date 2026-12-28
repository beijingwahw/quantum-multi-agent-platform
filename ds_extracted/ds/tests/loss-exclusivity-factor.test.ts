import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateLossExclusivityFactor,
  type LossExclusivityRequest,
} from '../src/research/loss-exclusivity-factor.js';
const fixture: LossExclusivityRequest = {
  contextId: 'dem',
  flagId: 'atom-7',
  mechanisms: ['1', '2', '3'],
  classes: [
    { id: 'A', probability: 1 / 3, mechanisms: ['1', '3'] },
    { id: 'B', probability: 1 / 3, mechanisms: ['2', '3'] },
    { id: 'C', probability: 1 / 3, mechanisms: ['3'] },
  ],
  incoming: [
    { mechanism: '1', zero: 1, one: 1 },
    { mechanism: '2', zero: 1, one: 1 },
    { mechanism: '3', zero: 1, one: 1 },
  ],
};
test('one-flag classes enforce exclusivity and extrinsic leave-one-out hard evidence', () => {
  const base = evaluateLossExclusivityFactor(fixture);
  assert.ok(Math.abs(base.extrinsic[0]!.probabilityOne! - 1 / 6) < 1e-14);
  assert.ok(Math.abs(base.extrinsic[2]!.probabilityOne! - 0.5) < 1e-14);
  const one = evaluateLossExclusivityFactor({
    ...fixture,
    incoming: [{ mechanism: '1', zero: 0, one: 1 }, ...fixture.incoming.slice(1)],
  });
  assert.deepEqual(one.classPosteriors, [
    { id: 'A', probability: 1, logProbability: 0 },
    { id: 'B', probability: 0, logProbability: null },
    { id: 'C', probability: 0, logProbability: null },
  ]);
  assert.equal(one.extrinsic[1]!.logProbabilityOne, null);
  assert.equal(one.extrinsic[1]!.probabilityOne, 0);
  assert.deepEqual(one.extrinsic[0], base.extrinsic[0]);
  const conflict = evaluateLossExclusivityFactor({
    ...fixture,
    incoming: [
      { mechanism: '1', zero: 0, one: 1 },
      { mechanism: '2', zero: 0, one: 1 },
      fixture.incoming[2]!,
    ],
  });
  assert.equal(conflict.status, 'inconsistent-evidence');
  assert.equal(conflict.classPosteriors, null);
  assert.equal(conflict.extrinsic[1]!.probabilityOne, 0);
  assert.equal(conflict.extrinsic[2]!.probabilityOne, null);
});
test('closed-form messages agree with independent small exponential bit enumeration', () => {
  let seed = 991;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let trial = 0; trial < 60; trial++) {
    const mechanisms = ['a', 'b', 'c', 'd', 'e'];
    const classes = [
      { id: '0', probability: 0.2, mechanisms: [...mechanisms] },
      { id: '1', probability: 0.3, mechanisms: mechanisms.filter(() => rng(3) > 0) },
      { id: '2', probability: 0.5, mechanisms: mechanisms.filter(() => rng(3) > 0) },
    ];
    const incoming = mechanisms.map((mechanism) => {
      const zero = rng(6),
        one = rng(6);
      return { mechanism, zero: (zero || one ? zero : 1) / 5, one: one / 5 };
    });
    const r = evaluateLossExclusivityFactor({ ...fixture, mechanisms, classes, incoming });
    for (let j = 0; j < mechanisms.length; j++) {
      const mass = [0, 0];
      for (const c of classes)
        for (let mask = 0; mask < 1 << mechanisms.length; mask++) {
          if (mechanisms.some((id, k) => mask & (1 << k) && !c.mechanisms.includes(id))) continue;
          let probability = c.probability / 2 ** c.mechanisms.length;
          for (let k = 0; k < mechanisms.length; k++) {
            if (k === j) continue;
            const e = incoming[k]!;
            probability *= (mask & (1 << k) ? e.one : e.zero) / (e.one + e.zero);
          }
          mass[(mask >> j) & 1]! += probability;
        }
      const expected = mass[1]! / (mass[0]! + mass[1]!);
      assert.ok(Math.abs(r.extrinsic[j]!.probabilityOne! - expected) < 1e-12);
    }
  }
});
test('log domain retains finite evidence beyond raw product underflow and rejects malformed contexts', () => {
  const mechanisms = Array.from({ length: 2048 }, (_, i) => String(i).padStart(4, '0'));
  const r = evaluateLossExclusivityFactor({
    ...fixture,
    mechanisms,
    classes: [{ id: 'all', probability: 1, mechanisms }],
    incoming: mechanisms.map((mechanism) => ({ mechanism, zero: 1, one: 1 })),
  });
  assert.equal(r.status, 'conditioned');
  assert.ok(r.logEvidence! < -1000);
  assert.ok(Math.abs(r.extrinsic[100]!.probabilityOne! - 0.5) < 1e-12);
  assert.throws(
    () => evaluateLossExclusivityFactor({ ...fixture, incoming: fixture.incoming.slice(1) }),
    /cover/,
  );
  assert.throws(
    () =>
      evaluateLossExclusivityFactor({
        ...fixture,
        classes: [{ id: 'A', mechanisms: ['1', '3'], probability: 1 }],
      }),
    /cover/,
  );
});

test('direct log input preserves rare nonzero extrinsic support without numeric round-trip', () => {
  const r = evaluateLossExclusivityFactor({
    ...fixture,
    incoming: [
      { mechanism: '1', logZero: -1000, logOne: 0 },
      { mechanism: '2', logZero: 0, logOne: 0 },
      { mechanism: '3', zero: 1, one: 1 },
    ],
  });
  const message = r.extrinsic.find((m) => m.mechanism === '2')!;
  assert.equal(message.probabilityOne, 0);
  assert.ok(message.logProbabilityOne! < -900);
  assert.notEqual(message.logProbabilityOne, null);
  assert.throws(
    () =>
      evaluateLossExclusivityFactor({
        ...fixture,
        incoming: [{ mechanism: '1', logZero: null, logOne: null }, ...fixture.incoming.slice(1)],
      }),
    /exclude both/,
  );
});

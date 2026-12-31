import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comparePaired, randomizedOrderSequence } from './bench-kit.js';
function driftFixture(pairing: 'ab' | 'abba', effect: number) {
  const rounds = 24,
    seed = 4211,
    order = randomizedOrderSequence(rounds, seed),
    size = pairing === 'ab' ? 2 : 4;
  let time = 0,
    calls = 0;
  const work = (cost: number) => {
    const block = Math.floor(calls / size),
      pos = calls % size;
    const slope = order[block] ? 1.4 : 1;
    time += 10 * cost * slope ** pos;
    calls++;
  };
  const a = { name: 'A', run: () => work(1) },
    b = { name: 'B', run: () => work(effect) };
  return comparePaired(a, b, {
    rounds,
    warmupRounds: 0,
    seed,
    pairing,
    clock: () => time,
    reference: () => {
      time += 10;
    },
  });
}
test('four-call crossover cancels block-varying log-linear drift without hiding actual arm effect', () => {
  const old = driftFixture('ab', 1),
    controlled = driftFixture('abba', 1);
  assert.equal(old.verdict, 'b-slower');
  assert.ok(old.medianRatio > 1.1);
  assert.equal(controlled.verdict, 'no-difference');
  assert.ok(Math.abs(controlled.medianRatio - 1) < 1e-12);
  assert.equal(controlled.callsPerArmPerRound, 2);
  const slow = driftFixture('abba', 1.25);
  assert.equal(slow.verdict, 'b-slower');
  assert.ok(Math.abs(slow.medianRatio - 1.25) < 1e-12);
  const fast = driftFixture('abba', 0.8);
  assert.equal(fast.verdict, 'b-faster');
  assert.ok(Math.abs(fast.medianRatio - 0.8) < 1e-12);
});

test('nonfinite clock cannot make a spurious A/B verdict', () => {
  const a = { name: 'same', run: () => {} };
  const r = comparePaired(a, a, {
    pairing: 'abba',
    rounds: 12,
    warmupRounds: 0,
    clock: () => NaN,
    reference: () => {},
  });
  assert.equal(r.verdict, 'inconclusive');
  assert.match(r.note, /Invalid/);
});

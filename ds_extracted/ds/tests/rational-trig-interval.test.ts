import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  rationalPiTrigIntervals,
  piFixedInterval,
  TRIG_INTERVAL_SCALE as S,
} from '../src/utils/rational-trig-interval.js';
test('Machin interval lies within independently known decimal pi bracket', () => {
  const p = piFixedInterval(),
    den = 10n ** 30n,
    lo = 3141592653589793238462643383279n,
    hi = lo + 1n;
  assert.ok(p.lower * den >= lo * S);
  assert.ok(p.upper * den <= hi * S);
  assert.ok(p.upper - p.lower < 10000n);
});
test('exact cardinal angles and rigorously enclosed pi/4 and pi/6', () => {
  assert.deepEqual(rationalPiTrigIntervals(0n, 1n), {
    cos: { lower: S, upper: S },
    sin: { lower: 0n, upper: 0n },
  });
  assert.deepEqual(rationalPiTrigIntervals(1n, 2n), {
    cos: { lower: 0n, upper: 0n },
    sin: { lower: S, upper: S },
  });
  assert.deepEqual(rationalPiTrigIntervals(1n, 1n), {
    cos: { lower: -S, upper: -S },
    sin: { lower: 0n, upper: 0n },
  });
  const p = rationalPiTrigIntervals(1n, 4n);
  for (const x of [p.cos, p.sin]) {
    assert.ok(2n * x.lower * x.lower <= S * S);
    assert.ok(2n * x.upper * x.upper >= S * S);
    assert.ok(x.upper - x.lower < 10000n);
  }
  const sixth = rationalPiTrigIntervals(1n, 6n);
  assert.ok(2n * sixth.sin.lower <= S && 2n * sixth.sin.upper >= S);
  assert.ok(
    4n * sixth.cos.lower * sixth.cos.lower <= 3n * S * S &&
      4n * sixth.cos.upper * sixth.cos.upper >= 3n * S * S,
  );
});
test('all quadrants and periods agree exactly in interval signs', () => {
  for (let i = 0; i <= 16; i++) {
    const a = rationalPiTrigIntervals(BigInt(i), 16n),
      b = rationalPiTrigIntervals(BigInt(i + 32), 16n),
      neg = rationalPiTrigIntervals(BigInt(-i), 16n);
    assert.deepEqual(a, b);
    assert.deepEqual(neg.cos, a.cos);
    assert.deepEqual(neg.sin, { lower: -a.sin.upper, upper: -a.sin.lower });
  }
});

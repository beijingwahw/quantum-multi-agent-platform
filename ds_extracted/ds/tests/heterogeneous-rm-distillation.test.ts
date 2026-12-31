import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateHeterogeneousRm15,
  rmAcceptanceOnlyErrorUpperBound,
} from '../src/research/heterogeneous-rm-distillation.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const value = (r: { numerator: string; denominator: string }) =>
  Number(r.numerator) / Number(r.denominator);
test('a heterogeneous block can improve most inputs but be strictly worse than its cleanest input', () => {
  const input = Array.from({ length: 15 }, (_, i) => (i === 14 ? f(1, 100_000_000) : f(1, 100)));
  const r = evaluateHeterogeneousRm15(input);
  assert.equal(r.improvesCleanestInput, false);
  assert.ok(value(r.conditionalAnyLogicalError) > 2000 * value(r.inputMinimum));
  assert.ok(value(r.acceptance) > 0.86);
  assert.throws(() => evaluateHeterogeneousRm15(input.slice(1)), /fifteen/);
  assert.throws(() => evaluateHeterogeneousRm15(input.map(() => f(3, 4))), /domain/);
});
test('exact logical triple attains the acceptance bound; other allocations cannot be inferred from acceptance alone', () => {
  // Check column labels 1,2,3 XOR to zero while logical parity is odd.
  const rates = Array.from({ length: 15 }, (_, i) => (i < 3 ? f(1, 10) : f(0, 1)));
  const r = evaluateHeterogeneousRm15(rates);
  assert.deepEqual(r.acceptance, f(73, 100));
  assert.deepEqual(r.conditionalAnyLogicalError, f(1, 730));
  const sameAcceptance = evaluateHeterogeneousRm15(
    Array.from({ length: 15 }, (_, i) => (i === 0 ? f(27, 100) : f(0, 1))),
  );
  assert.deepEqual(sameAcceptance.acceptance, r.acceptance);
  assert.deepEqual(sameAcceptance.conditionalAnyLogicalError, f(0, 1));
  const bound = rmAcceptanceOnlyErrorUpperBound(r.acceptance);
  const observed = r.conditionalAnyLogicalError;
  assert.ok(
    BigInt(bound.upper.numerator) * BigInt(observed.denominator) >=
      BigInt(observed.numerator) * BigInt(bound.upper.denominator),
  );
  assert.ok(Math.abs(value(bound.upper) - value(observed)) < 1e-15);
  assert.deepEqual(rmAcceptanceOnlyErrorUpperBound(f(1, 4)).upper, f(1, 2));
  assert.deepEqual(rmAcceptanceOnlyErrorUpperBound(f(1, 1)).upper, f(0, 1));
  assert.throws(() => rmAcceptanceOnlyErrorUpperBound(f(1, 2), 1), /precision/);
});
test('seeded heterogeneous independent rates satisfy the exact outward acceptance-only upper bound', () => {
  let s = 129;
  const draw = (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s >>> 16) % n;
  };
  for (let trial = 0; trial < 24; trial++) {
    const rates = Array.from({ length: 15 }, () => f(draw(20), 100));
    const r = evaluateHeterogeneousRm15(rates),
      upper = rmAcceptanceOnlyErrorUpperBound(r.acceptance).upper;
    const actual = r.conditionalAnyLogicalError;
    assert.ok(
      BigInt(upper.numerator) * BigInt(actual.denominator) >=
        BigInt(actual.numerator) * BigInt(upper.denominator),
    );
  }
});

test('six heterogeneous RM15 patterns cross-check against independent exhaustive weighted bitstrings', () => {
  for (let trial = 0; trial < 6; trial++) {
    const weights = Array.from({ length: 15 }, (_, i) => (i * 7 + trial * 3) % 15);
    const model = evaluateHeterogeneousRm15(weights.map((w) => f(w, 32)));
    let accepted = 0n,
      logical = 0n;
    for (let mask = 0; mask < 32768; mask++) {
      let syndrome = 0,
        parity = 0,
        mass = 1n;
      for (let i = 0; i < 15; i++) {
        if (mask & (1 << i)) {
          syndrome ^= i + 1;
          parity ^= 1;
          mass *= BigInt(weights[i]!);
        } else mass *= BigInt(32 - weights[i]!);
      }
      if (syndrome === 0) {
        accepted += mass;
        if (parity) logical += mass;
      }
    }
    const a = model.acceptance,
      e = model.conditionalAnyLogicalError;
    assert.equal(BigInt(a.numerator) * 32n ** 15n, accepted * BigInt(a.denominator));
    assert.equal(BigInt(e.numerator) * accepted, logical * BigInt(e.denominator));
  }
});

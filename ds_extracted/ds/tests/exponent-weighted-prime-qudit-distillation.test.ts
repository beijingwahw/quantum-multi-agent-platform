import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateExponentWeightedPrimeQuditDistillation } from '../src/research/exponent-weighted-prime-qudit-distillation.js';
import { verifyExponentWeightedPrimeQuditDistillation } from '../src/research/exponent-weighted-prime-qudit-distillation-replay.js';
test('exact weighted p=7 normalized output categorical distribution matches direct complete 64-event biased census', () => {
  const code = {
    prime: 7,
    rows: [Array<number>(7).fill(1), Array.from({ length: 7 }, (_, i) => i)],
    exponents: Array.from({ length: 7 }, (_, i) => (i * i + 1) % 7),
    punctures: [0],
  };
  const r = {
    code,
    siteWeights: Array.from({ length: 6 }, () => [2, 1, 0, 0, 0, 0, 0]),
    maxStates: 49,
    maxTransitions: 1000,
    maxIntegerBits: 256,
  };
  const e = evaluateExponentWeightedPrimeQuditDistillation(r);
  assert.equal(verifyExponentWeightedPrimeQuditDistillation(r, e).valid, true);
  const direct = new Map<number, bigint>();
  for (let mask = 0; mask < 64; mask++) {
    const error = Array.from({ length: 6 }, (_, j) => (mask >> j) & 1);
    if (error.reduce((s, x, i) => s + x * (i + 1), 0) % 7 !== 0) continue;
    const weight = 2n ** BigInt(6 - error.reduce((s, x) => s + x, 0)),
      key = (3 * error.reduce((s, x) => s + x, 0)) % 7;
    direct.set(key, (direct.get(key) ?? 0n) + weight);
  }
  assert.equal(e.acceptedLogicalMass.length, direct.size);
  for (const row of e.acceptedLogicalMass) {
    assert.ok(row.mass);
    assert.equal(
      BigInt(row.mass.numerator) * 729n,
      direct.get(row.key)! * BigInt(row.mass.denominator),
    );
  }
  const forged = structuredClone(e);
  forged.acceptedLogicalMass[0]!.key = 6;
  assert.equal(verifyExponentWeightedPrimeQuditDistillation(r, forged).valid, false);
  assert.throws(
    () => evaluateExponentWeightedPrimeQuditDistillation({ ...r, maxIntegerBits: 1 }),
    /integer budget/,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteHeterogeneousParityFrameLaw } from '../src/research/finite-heterogeneous-parity-frame-law.js';
import { compileFiniteRepeatedParityFrameLaw } from '../src/research/finite-repeated-parity-frame-law.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('heterogeneous parity frame law reproduces the paper and fails closed at explicit work cap', () => {
  const r = {
      aliceDataFlip: f(1, 400),
      bobDataFlip: f(1, 12),
      parityReadFlips: [f(1, 8), f(1, 8), f(1, 8)],
      aliceReadCount: 2,
      maxIntegerBits: 128,
      maxWordEvaluations: 8,
    },
    a = compileFiniteHeterogeneousParityFrameLaw(r);
  assert.deepEqual(a.certificate?.law, compileFiniteRepeatedParityFrameLaw().certificate.law);
  assert.equal(
    compileFiniteHeterogeneousParityFrameLaw({ ...r, maxWordEvaluations: 7 }).status,
    'heterogeneous-parity-word-budget-exhausted',
  );
});
test('unequal and deterministic readings are normalized with exact Bob error marginal', () => {
  const a = compileFiniteHeterogeneousParityFrameLaw({
    aliceDataFlip: f(1, 3),
    bobDataFlip: f(2, 5),
    parityReadFlips: [f(0, 1), f(1, 1), f(1, 4), f(2, 7)],
    aliceReadCount: 1,
    maxIntegerBits: 128,
    maxWordEvaluations: 16,
  });
  assert.equal(a.certificate?.wordEvaluations, 16);
  const law = a.certificate.law,
    D = BigInt(law.denominator);
  assert.equal(
    law.atoms.reduce((s, x) => s + BigInt(x.numerator), 0n),
    D,
  );
  assert.equal(
    law.atoms.filter((x) => x.hiddenBit === 1).reduce((s, x) => s + BigInt(x.numerator), 0n) * 5n,
    2n * D,
  );
  assert(law.atoms.some((x) => x.numerator === '0'));
});

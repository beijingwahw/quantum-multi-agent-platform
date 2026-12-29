import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFiniteKrylovCharacteristic as evaluate,
  type FiniteKrylovCharacteristicRequest,
} from '../src/research/finite-krylov-characteristic.js';
const base: FiniteKrylovCharacteristicRequest = {
  contextId: 'krylov',
  spectrum: [
    { energy: -1, weightNumerator: 1, weightDenominator: 2 },
    { energy: 1, weightNumerator: 1, weightDenominator: 2 },
  ],
  timePhase: { realNumerator: 3, imagNumerator: -4, denominator: 5 },
  complexityPhase: { realNumerator: 0, imagNumerator: 1, denominator: 1 },
  maxWork: 100000,
  maxIntegerBits: 16384,
};
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('two-level orthogonal Krylov distribution and phase derivative are exact', () => {
  const r = evaluate(base);
  assert.equal(r.dimension, 2);
  assert.deepEqual(
    r.recurrence.map((x) => x.probability),
    [p(9, 25), p(16, 25)],
  );
  assert.deepEqual(r.complexityMean, p(16, 25));
  assert.deepEqual(r.complexityVariance, p(144, 625));
  assert.deepEqual(r.loschmidtCharacteristic, { real: p(9, 25), imag: p(16, 25) });
  assert.deepEqual(r.characteristicDerivativeAtZero, { real: p(0), imag: p(16, 25) });
});
test('degenerate levels merge and a pure spectral point has zero complexity', () => {
  const r = evaluate({
    ...base,
    spectrum: [
      { energy: 5, weightNumerator: 1, weightDenominator: 3 },
      { energy: 5, weightNumerator: 2, weightDenominator: 3 },
      { energy: 10, weightNumerator: 0, weightDenominator: 1 },
    ],
  });
  assert.equal(r.dimension, 1);
  assert.deepEqual(r.complexityMean, p(0));
  assert.deepEqual(r.recurrence[0]?.alpha, p(5));
  assert.throws(
    () => evaluate({ ...base, timePhase: { realNumerator: 1, imagNumerator: 1, denominator: 1 } }),
    /unitary/,
  );
  assert.throws(() => evaluate({ ...base, maxWork: 1 }), /work/);
});
test('finite spectrum at zero time stays exactly in the initial Krylov direction', () => {
  for (let n = 2; n <= 12; n++) {
    const r = evaluate({
      ...base,
      timePhase: { realNumerator: 1, imagNumerator: 0, denominator: 1 },
      spectrum: Array.from({ length: n }, (_, i) => ({
        energy: i - 4,
        weightNumerator: 1,
        weightDenominator: n,
      })),
    });
    assert.equal(r.dimension, n);
    assert.deepEqual(r.recurrence[0]?.probability, p(1));
    assert.ok(r.recurrence.slice(1).every((t) => t.probability.numerator === '0'));
    assert.deepEqual(r.complexityMean, p(0));
  }
});

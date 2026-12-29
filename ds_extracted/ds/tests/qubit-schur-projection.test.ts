import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateQubitSchurProjection as evaluate,
  type QubitSchurProjectionRequest,
} from '../src/research/qubit-schur-projection.js';
const c = {
  id: 'mixed',
  weightNumerator: 1,
  weightDenominator: 1,
  minorEigenvalueNumerator: 1,
  minorEigenvalueDenominator: 2,
};
const base: QubitSchurProjectionRequest = {
  contextId: 'schur',
  copies: 2,
  components: [c],
  maximumMinorRow: 0,
  maximumRetainedQubits: 2,
  maximumRejectedProbabilityNumerator: 1,
  maximumRejectedProbabilityDenominator: 4,
  maxIntegerBits: 16384,
  maxWork: 100000,
};
const p = (numerator: number, denominator = 1) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
test('two copies reproduce swap-test purity, block dimensions, and exact rank restriction', () => {
  const r = evaluate(base);
  assert.deepEqual(r.distribution, [
    { minorRow: 0, dimension: '3', probability: p(3, 4) },
    { minorRow: 1, dimension: '1', probability: p(1, 4) },
  ]);
  assert.deepEqual(r.rejectedMass, p(1, 4));
  assert.equal(r.meetsRejectionBudget, true);
  const a = evaluate({ ...base, maximumRetainedQubits: 1 });
  assert.equal(a.selectedMinorRow, -1);
  assert.deepEqual(a.rejectedMass, p(1));
  assert.equal(a.requiredRetainedQubits, null);
  const b = evaluate({ ...base, maximumMinorRow: 1 });
  assert.equal(b.requiredRetainedQubits, 2);
  assert.deepEqual(b.rejectedMass, p(0));
});
test('latent spectrum mixture is not a sitewise average spectrum', () => {
  const r = evaluate({
    ...base,
    components: [
      { ...c, id: 'pure', weightDenominator: 2, minorEigenvalueNumerator: 0 },
      { ...c, weightDenominator: 2 },
    ],
  });
  assert.deepEqual(r.rejectedMass, p(1, 8));
  const mean = evaluate({ ...base, components: [{ ...c, minorEigenvalueDenominator: 4 }] });
  assert.deepEqual(mean.rejectedMass, p(3, 16));
});
test('exact distribution matches a separate binomial/weight-space multiplicity census', () => {
  for (let n = 1; n <= 12; n++)
    for (let den = 2; den <= 7; den++) {
      const r = evaluate({
        ...base,
        copies: n,
        maximumMinorRow: Math.floor(n / 2),
        maximumRetainedQubits: n,
        components: [{ ...c, minorEigenvalueDenominator: den }],
      });
      const choose = (n: number, k: number) => {
        let a = 1;
        for (let i = 1; i <= k; i++) a = (a * (n - i + 1)) / i;
        return a;
      };
      for (const t of r.distribution) {
        let expected = 0;
        for (let j = t.minorRow; j <= n - t.minorRow; j++)
          expected +=
            (choose(n, t.minorRow) - (t.minorRow === 0 ? 0 : choose(n, t.minorRow - 1))) *
            ((den - 1) / den) ** (n - j) *
            (1 / den) ** j;
        assert.ok(
          Math.abs(Number(t.probability.numerator) / Number(t.probability.denominator) - expected) <
            1e-13,
        );
      }
    }
  assert.throws(() => evaluate({ ...base, maxWork: 1 }), /work/);
  assert.throws(
    () => evaluate({ ...base, components: [{ ...c, weightDenominator: 2 }] }),
    /weights/,
  );
});

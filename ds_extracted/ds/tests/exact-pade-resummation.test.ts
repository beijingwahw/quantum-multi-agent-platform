import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyExactPadeResummation as cert } from '../src/research/exact-pade-resummation.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r = (numerator: string, denominator = '1') => ({ numerator, denominator });
test('exact matching recovers rational function outside its Taylor radius and reports a real pole separately', () => {
  const o = {
    coefficients: [f(1), f(1), f(1), f(1), f(1)],
    denominatorDegree: 2,
    evaluationPoint: f(2),
  };
  const x = cert(o);
  assert.deepEqual(x.singularDegrees, [2]);
  assert.equal(x.selectedDenominatorDegree, 1);
  assert.deepEqual(x.denominatorCoefficients, [r('1'), r('-1')]);
  assert.deepEqual(x.value, r('-1'));
  assert.deepEqual(x.taylorValue, r('31'));
  const pole = cert({ ...o, evaluationPoint: f(1) });
  assert.equal(pole.value, null);
  assert.equal(pole.poleAtEvaluationPoint, true);
  assert.equal(pole.approximationAccuracyCertified, false);
});
test('a polynomial or zero series is represented exactly with explicit singular rank reduction', () => {
  const x = cert({
    coefficients: [f(2), f(3), f(0), f(0), f(0)],
    denominatorDegree: 2,
    evaluationPoint: f(2, 3),
  });
  assert.deepEqual(x.value, r('4'));
  assert.equal(x.selectedDenominatorDegree, 0);
  assert.deepEqual(x.singularDegrees, [2, 1]);
  assert.throws(
    () => cert({ coefficients: [f(1), f(1), f(1)], denominatorDegree: 2, evaluationPoint: f(1) }),
    /degrees/,
  );
});
test('a balanced second-order denominator exactly recovers nontrivial quadratic rational series', () => {
  const x = cert({
    coefficients: [f(1), f(2), f(5), f(12), f(29)],
    denominatorDegree: 2,
    evaluationPoint: f(1, 10),
  });
  assert.deepEqual(x.denominatorCoefficients, [r('1'), r('-2'), r('-1')]);
  assert.deepEqual(x.value, r('100', '79'));
  assert.equal(x.matchedSeriesThroughOrder, 4);
});

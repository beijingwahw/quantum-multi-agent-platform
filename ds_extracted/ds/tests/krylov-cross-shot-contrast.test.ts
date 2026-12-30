import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditKrylovCrossShotContrast,
  type KrylovCrossShotContrastRequest,
} from '../src/research/krylov-cross-shot-contrast.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const shot = (plus: number, minus: number) => ({ plus, minus, halfWidth: f(1, 2) });
const r: KrylovCrossShotContrastRequest = {
  assumptions: 'predeclared-fixed-coefficients-iid-binary-hadamard-cohorts',
  leftCoefficients: [c(1)],
  rightCoefficients: [c(1)],
  alphaA: f(2),
  alphaB: f(3),
  failureProbability: f(1, 10),
  cohorts: [{ row: 0, column: 0, cohortId: '0', x: shot(100, 0), y: shot(50, 50) }],
  maxRationalBits: 256,
};
test('known normalization is charged without postselection or division by small preparation amplitude', () => {
  const e = auditKrylovCrossShotContrast(r);
  assert.equal(e.status, 'simultaneous-fixed-contrast-certified');
  assert.deepEqual(e.unionFailureUpper, f(2, 25));
  assert.deepEqual(e.contrast?.point, {
    realNumerator: '6',
    imaginaryNumerator: '0',
    denominator: '1',
  });
  assert.deepEqual(e.contrast?.real, { lower: f(3), upper: f(6) });
  assert.deepEqual(e.contrast?.imaginary, { lower: f(-3), upper: f(3) });
  assert.equal(
    auditKrylovCrossShotContrast({ ...r, failureProbability: f(1, 100) }).status,
    'confidence-budget-not-certified',
  );
});
test('complex fixed coefficients rotate interval signs and aliases/incomplete matrix populations are rejected', () => {
  const e = auditKrylovCrossShotContrast({ ...r, rightCoefficients: [c(0, 1)] });
  assert.deepEqual(e.contrast?.real, { lower: f(-3), upper: f(3) });
  assert.deepEqual(e.contrast?.imaginary, { lower: f(3), upper: f(6) });
  const zero = auditKrylovCrossShotContrast({
    ...r,
    cohorts: [{ ...r.cohorts[0]!, x: shot(50, 50) }],
  });
  assert.deepEqual(zero.contrast?.point, {
    realNumerator: '0',
    imaginaryNumerator: '0',
    denominator: '1',
  });
  assert.throws(
    () => auditKrylovCrossShotContrast({ ...r, leftCoefficients: [c(1), c(1)] }),
    /population|plan/,
  );
  assert.throws(
    () =>
      auditKrylovCrossShotContrast({
        ...r,
        leftCoefficients: [c(1), c(1)],
        cohorts: [r.cohorts[0]!, { ...r.cohorts[0]!, row: 1 }],
      }),
    /identity/,
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyBuresResidualWitness,
  type BuresResidualWitness,
  type RationalSymmetricMatrix,
} from '../src/research/bures-residual-certificate.js';
const m = (d: number, a: number[][]): RationalSymmetricMatrix => ({
  denominator: d,
  numerators: a,
});
const fixture: BuresResidualWitness = {
  current: m(20, [
    [10, 1, 1],
    [1, 4, 1],
    [1, 1, 6],
  ]),
  reference: m(80, [
    [10, 2, 3],
    [2, 16, 6],
    [3, 6, 54],
  ]),
  tangent: m(1, [
    [1, 2, 0],
    [2, -1, 0],
    [0, 0, 0],
  ]),
  factor: m(2, [
    [1, 0, 0],
    [0, 2, 0],
    [0, 0, 3],
  ]),
  currentLowerNumerator: 1,
  referenceLowerNumerator: 1,
  factorLowerNumerator: 1,
};
// Strict proof requires eigenvalues > shift, not equality; scale factor denominator.
const exact = {
  ...fixture,
  factor: m(4, [
    [2, 0, 0],
    [0, 4, 0],
    [0, 0, 6],
  ]),
};
const val = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('noncommuting three-level rational fixture has exact geometric factor and signed rate', () => {
  const r = certifyBuresResidualWitness(exact);
  assert.equal(r.exactFactor, true);
  assert.deepEqual(r.fidelity, {
    lower: { numerator: '81', denominator: '100' },
    upper: { numerator: '81', denominator: '100' },
  });
  assert.deepEqual(r.fidelityRate, {
    lower: { numerator: '-9', denominator: '20' },
    upper: { numerator: '-9', denominator: '20' },
  });
});
test('inexact witness encloses exact value without declaring physical equality', () => {
  const r = certifyBuresResidualWitness({
    ...exact,
    factor: m(1000000, [
      [500001, 0, 0],
      [0, 1000000, 0],
      [0, 0, 1499999],
    ]),
    factorLowerNumerator: 400000,
    currentLowerNumerator: 2,
    referenceLowerNumerator: 5,
  });
  assert.equal(r.exactFactor, false);
  assert.ok(val(r.fidelity.lower) <= 0.81 && val(r.fidelity.upper) >= 0.81);
  assert.ok(val(r.fidelityRate.lower) <= -0.45 && val(r.fidelityRate.upper) >= -0.45);
  assert.ok(val(r.fidelityRate.upper) - val(r.fidelityRate.lower) < 0.01);
});
test('strict lower bound, indefinite factor, malformed tangent and singular density are refused', () => {
  assert.throws(() => certifyBuresResidualWitness(fixture), /lower bound/);
  assert.throws(
    () =>
      certifyBuresResidualWitness({
        ...exact,
        factor: m(4, [
          [2, 0, 0],
          [0, -4, 0],
          [0, 0, 6],
        ]),
      }),
    /lower bound/,
  );
  assert.throws(
    () =>
      certifyBuresResidualWitness({
        ...exact,
        tangent: m(1, [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 0],
        ]),
      }),
    /trace/,
  );
  assert.throws(
    () =>
      certifyBuresResidualWitness({
        ...exact,
        current: m(20, [
          [20, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ]),
      }),
    /lower bound/,
  );
});
test('uniform current/reference gives exact zero tangent rate even with coherence', () => {
  const r = certifyBuresResidualWitness({
    ...exact,
    reference: exact.current,
    factor: m(2, [
      [2, 0, 0],
      [0, 2, 0],
      [0, 0, 2],
    ]),
  });
  assert.equal(val(r.fidelity.lower), 1);
  assert.equal(val(r.fidelityRate.lower), 0);
  assert.equal(val(r.fidelityRate.upper), 0);
});
import { findCertifiedBuresWitness } from '../src/research/bures-residual-certificate.js';
test('independent candidate search yields a strict residual certificate, coarse grid is refused', () => {
  const result = findCertifiedBuresWitness({
    ...exact,
    currentLowerNumerator: 2,
    referenceLowerNumerator: 5,
    factorDenominator: 1000000000,
    maxFactorErrorNumerator: 1,
    maxFactorErrorDenominator: 1000000,
  });
  assert.equal(result.status, 'certified');
  const c = result.certificate;
  assert.ok(val(c.fidelity.lower) <= 0.81 && val(c.fidelity.upper) >= 0.81);
  assert.ok(val(c.fidelityRate.lower) <= -0.45 && val(c.fidelityRate.upper) >= -0.45);
  assert.ok(val(c.factorFrobeniusErrorUpper) <= 1e-6);
  const coarse = findCertifiedBuresWitness({
    ...exact,
    factorDenominator: 1,
    maxFactorErrorNumerator: 1,
    maxFactorErrorDenominator: 1000000,
  });
  assert.equal(coarse.status, 'unresolved');
});

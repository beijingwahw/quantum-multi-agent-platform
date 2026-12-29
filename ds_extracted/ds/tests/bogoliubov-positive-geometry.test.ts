import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBogoliubovPositiveGeometry as evaluate,
  type BogoliubovGeometryRequest,
} from '../src/research/bogoliubov-positive-geometry.js';
const fixture: BogoliubovGeometryRequest = {
  contextId: 'single-squeeze',
  energies: [1],
  energyDenominator: 1,
  couplingDenominator: 1,
  mode: 0,
  occupations: [2],
  transitions: [{ sector: 'pair', first: 0, second: 0, mu: [2, 0], nu: [0, 0] }],
  maxIntegerBits: 256,
};
const read = (v: {
  xxNumerator: string;
  xyNumerator: string;
  yyNumerator: string;
  denominator: string;
}) => [v.xxNumerator, v.xyNumerator, v.yyNumerator].map((x) => Number(x) / Number(v.denominator));
test('single-mode squeeze has negative symplectic metric and positive vacuum-subtracted metric', () => {
  const r = evaluate(fixture);
  assert.deepEqual(read(r.symplecticTensor), [-1, 0, 0]);
  assert.equal(r.symplecticMetricPsd, false);
  assert.deepEqual(read(r.positiveMetric), [1, 0, 0]);
  assert.deepEqual(read(r.vacuumMetric), [0.5, 0, 0]);
  assert.deepEqual(read(r.singleModeMetric), [1.5, 0, 0]);
  assert.deepEqual(read(r.manyBodyMetric), [3.5, 0, 0]);
  assert.deepEqual(read(r.vacuumSubtractedMetric), [1, 0, 0]);
});
test('number and pairing curvature signs are retained and positive metric does not cancel', () => {
  const r = evaluate({
    ...fixture,
    energies: [1, 3],
    occupations: [1, 0],
    transitions: [
      { sector: 'number', first: 0, second: 1, mu: [2, 0], nu: [0, 2] },
      { sector: 'pair', first: 0, second: 1, mu: [4, 0], nu: [0, 4] },
    ],
  });
  assert.deepEqual(read(r.symplecticTensor), [0, 0, 0]);
  assert.deepEqual(read(r.positiveMetric), [2, 0, 2]);
  assert.equal(r.symplecticCurvature.numerator, '0');
  assert.deepEqual(read(r.vacuumSubtractedMetric), [2, 0, 2]);
  const other = evaluate({
    ...fixture,
    energies: [1, 3],
    mode: 1,
    occupations: [0, 1],
    transitions: [
      { sector: 'number', first: 0, second: 1, mu: [2, 0], nu: [0, 2] },
      { sector: 'pair', first: 0, second: 1, mu: [4, 0], nu: [0, 4] },
    ],
  });
  assert.equal(
    Number(other.symplecticCurvature.numerator) / Number(other.symplecticCurvature.denominator),
    -4,
  );
});
test('energy and coupling units retain exact normalization and malformed models fail closed', () => {
  const r = evaluate({
    ...fixture,
    energies: [2],
    energyDenominator: 2,
    couplingDenominator: 2,
    transitions: [{ sector: 'pair', first: 0, second: 0, mu: [4, 0], nu: [0, 0] }],
  });
  assert.deepEqual(read(r.positiveMetric), [1, 0, 0]);
  assert.throws(() => evaluate({ ...fixture, energies: [1, 1], occupations: [0, 0] }), /stable/);
  assert.throws(
    () => evaluate({ ...fixture, transitions: [fixture.transitions[0]!, fixture.transitions[0]!] }),
    /Duplicate/,
  );
  assert.throws(() => evaluate({ ...fixture, maxIntegerBits: 1 }), /integer budget/);
});

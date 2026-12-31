import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateGaussianDisplacementEvidence as evaluate,
  type GaussianDisplacementEvidenceRequest,
} from '../src/research/gaussian-displacement-evidence.js';
const fixture: GaussianDisplacementEvidenceRequest = {
  contextId: 'squeezed',
  modes: 1,
  pureCovarianceNumerators: [
    [1, 0],
    [0, 4],
  ],
  pureCovarianceDenominator: 4,
  displacementRNumerators: [
    [1, 0],
    [0, 0],
  ],
  displacementRDenominator: 100,
  maxTvd: { numerator: 1, denominator: 100 },
};
test('pure covariance inverse identity gives a directed linear displacement TVD bound', () => {
  const r = evaluate(fixture);
  assert.equal(
    Number(r.traceInverseNoise.numerator) / Number(r.traceInverseNoise.denominator),
    0.04,
  );
  assert.equal(r.tvdBudgetCertified, true);
  assert.equal(r.outputPClassicalCertified, false);
  const p = evaluate({ ...fixture, displacementRDenominator: 2 });
  assert.equal(p.outputPClassicalCertified, true);
  assert.equal(p.pClassicalInertia.zero, 1);
  assert.equal(p.tvdBudgetCertified, false);
});
test('vacuum thermal example lies within the bound and PSD criterion is exact', () => {
  const r = evaluate({
    ...fixture,
    pureCovarianceNumerators: [
      [1, 0],
      [0, 1],
    ],
    pureCovarianceDenominator: 2,
    displacementRNumerators: [
      [1, 0],
      [0, 1],
    ],
    displacementRDenominator: 10,
  });
  const bound = Number(r.tvdUpper.numerator) / Number(r.tvdUpper.denominator);
  assert.ok(bound >= 0.1 / (2 + 0.1));
  assert.equal(r.outputPClassicalCertified, true);
});
test('mixed, asymmetric and nonpositive noise models fail closed', () => {
  assert.throws(
    () =>
      evaluate({
        ...fixture,
        pureCovarianceNumerators: [
          [4, 0],
          [0, 4],
        ],
      }),
    /pure Gaussian/,
  );
  assert.throws(
    () =>
      evaluate({
        ...fixture,
        displacementRNumerators: [
          [0, 1],
          [1, 0],
        ],
      }),
    /PSD/,
  );
  assert.throws(
    () =>
      evaluate({
        ...fixture,
        displacementRNumerators: [
          [1, 1],
          [0, 1],
        ],
      }),
    /Asymmetric/,
  );
});

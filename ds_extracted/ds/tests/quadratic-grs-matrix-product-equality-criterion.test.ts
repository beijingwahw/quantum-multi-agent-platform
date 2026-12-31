import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQuadraticGrsMatrixProductEquality } from '../src/research/quadratic-grs-matrix-product-equality-criterion.js';
test('odd-characteristic two-choice syndrome criterion proves nonnested GF(9) strict bound', () => {
  const r = {
    field: { prime: 3, linear: 0, constant: 1 },
    first: { evaluationPoints: [0, 1], multipliers: [1, 1], dimension: 1 },
    second: { evaluationPoints: [0, 1], multipliers: [1, 1], dimension: 2 },
    definingMatrix: [
      [1, 1],
      [1, 2],
    ],
    maxMinimumSupports: 2,
    maxHalfAssignments: 6,
  };
  const p = certifyQuadraticGrsMatrixProductEquality(r);
  assert.equal(p.status, 'certified-quadratic-GRS-strict-improvement');
  assert.equal(p.certificate?.certifiedLowerBound, 2);
  assert.equal(p.certificate?.minimumSupportsChecked, 2);
  assert.equal(
    certifyQuadraticGrsMatrixProductEquality({ ...r, maxHalfAssignments: 5 }).status,
    'quadratic-GRS-criterion-budget-exhausted',
  );
});

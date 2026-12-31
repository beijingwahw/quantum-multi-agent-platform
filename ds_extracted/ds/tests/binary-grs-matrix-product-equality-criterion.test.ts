import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyBinaryGrsMatrixProductEquality } from '../src/research/binary-grs-matrix-product-equality-criterion.js';
test('binary affine syndrome reproduces strict bound for a 2x2 nonnested GRS fixture', () => {
  const r = {
    field: { degree: 2, modulus: 0b111 },
    first: { evaluationPoints: [0, 1], multipliers: [1, 1], dimension: 1 },
    second: { evaluationPoints: [0, 1], multipliers: [1, 1], dimension: 2 },
    definingMatrix: [
      [1, 1],
      [1, 2],
    ],
    maxMinimumSupports: 2,
  };
  const p = certifyBinaryGrsMatrixProductEquality(r);
  assert.equal(p.status, 'certified-two-GRS-matrix-product-strict-improvement');
  assert.equal(p.certificate?.standardLowerBound, 1);
  assert.equal(p.certificate?.certifiedLowerBound, 2);
  assert.equal(p.certificate?.minimumSupportsChecked, 2);
});

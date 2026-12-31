import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQuadraticMatrixProductQuantumCode } from '../src/research/quadratic-matrix-product-quantum-code.js';
const r = {
  field: { prime: 2, linear: 1, constant: 1 },
  definingMatrix: [
    [1, 0],
    [1, 1],
  ],
  constituentGenerators: [
    [[1, 1]],
    [
      [1, 0],
      [0, 1],
    ],
  ],
  maxPrefixWords: 20,
  maxConstituentWords: 20,
  maxProductWords: 64,
};
test('GF(4) matrix-product code has stronger classical distance and pure [[4,2,2]] quantum parameters', () => {
  const p = certifyQuadraticMatrixProductQuantumCode(r);
  assert.equal(p.status, 'certified-Hermitian-dual-containing-matrix-product-code');
  assert.equal(p.certificate?.standardClassicalLowerBound, 1);
  assert.equal(p.certificate?.exactClassicalDistance, 2);
  assert.equal(p.certificate?.quantumDimension, 2);
  assert.equal(p.certificate?.quantumDistance, 2);
  assert.equal(p.certificate?.dualDistance, 4);
  assert.equal(p.certificate?.pureToQuantumDistance, true);
  assert.equal(p.certificate?.dualWordsWithinProduct, 4);
  assert.equal(
    certifyQuadraticMatrixProductQuantumCode({ ...r, maxProductWords: 63 }).status,
    'quadratic-matrix-product-word-budget-exhausted',
  );
});
test('non-dual-containing code never receives quantum parameters', () => {
  const p = certifyQuadraticMatrixProductQuantumCode({
    ...r,
    definingMatrix: [[1]],
    constituentGenerators: [[[1, 0]]],
    maxPrefixWords: 4,
    maxConstituentWords: 4,
    maxProductWords: 4,
  });
  assert.equal(p.status, 'certified-matrix-product-not-Hermitian-dual-containing');
  assert.equal(p.certificate?.quantumDistance, null);
});

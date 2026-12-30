import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperGrsQuantumParameters } from '../src/research/matrix-product-paper-grs-quantum-parameters.js';
test('actual G1 and larger G3 matrices certify via minimum GRS support affine syndrome', () => {
  const a = certifyMatrixProductPaperGrsQuantumParameters('G1', 1000).proof.certificate,
    b = certifyMatrixProductPaperGrsQuantumParameters('G3', 12000).proof.certificate;
  assert.equal(a?.exactQuantumDistance, 6);
  assert.equal(a?.quantumDimension, 4);
  assert.equal(b?.quantumDimension, 8);
  assert.equal(b?.quantumDistanceLowerBound, 10);
  assert.equal(b?.exactQuantumDistance, 10);
  assert.equal(b?.pureToQuantumDistance, true);
  assert.equal(b?.criterion.certificate?.minimumSupportsChecked, 11440);
});

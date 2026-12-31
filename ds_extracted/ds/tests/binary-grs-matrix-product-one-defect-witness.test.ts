import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperGrsQuantumParameters } from '../src/research/matrix-product-paper-grs-quantum-parameters.js';
import { findBinaryGrsMatrixProductOneDefectWitness } from '../src/research/binary-grs-matrix-product-one-defect-witness.js';
test('published G2 strict classical lower bound can be closed by a one-defect witness', () => {
  const r = certifyMatrixProductPaperGrsQuantumParameters('G2', 2000).request,
    p = findBinaryGrsMatrixProductOneDefectWitness(r, 150000);
  assert.equal(p.status, 'certified-matrix-product-one-defect-upper-witness');
  assert.equal(p.certificate?.exactClassicalDistance, 9);
  assert.equal(p.certificate?.witness.product.filter((x) => x !== 0).length, 9);
});

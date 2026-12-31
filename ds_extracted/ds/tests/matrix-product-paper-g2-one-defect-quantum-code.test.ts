import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG2OneDefectQuantumCode } from '../src/research/matrix-product-paper-g2-one-defect-quantum-code.js';
test('published G2 GF(16) generator has exact pure [[26,4,9]]_4 quantum parameters', () => {
  const p = certifyMatrixProductPaperG2OneDefectQuantumCode(2000, 150000, 100000);
  assert.equal(p.status, 'certified-exact-published-G2-quantum-code-distance');
  assert.equal(p.certificate?.length, 26);
  assert.equal(p.certificate?.quantumDimension, 4);
  assert.equal(p.certificate?.exactQuantumDistance, 9);
  assert.equal(p.certificate?.pureToQuantumDistance, true);
});

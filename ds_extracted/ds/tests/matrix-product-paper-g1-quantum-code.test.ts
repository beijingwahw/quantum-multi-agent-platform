import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG1QuantumCode } from '../src/research/matrix-product-paper-g1-quantum-code.js';
test('reconstruct published explicit GF(16) G1 generator and verify actual quantum code parameters', () => {
  const p = certifyMatrixProductPaperG1QuantumCode(20000),
    c = p.proof.certificate;
  assert.equal(p.generator.length, 10);
  assert.equal(p.generator[0]?.length, 16);
  assert.equal(c?.hermitianDualContaining, true);
  assert.equal(c?.quantumAlphabet, 4);
  assert.equal(c?.quantumDimension, 4);
  assert.equal(c?.exactClassicalDistance, 6);
  assert.equal(c?.exactQuantumDistance, 6);
  assert.equal(c?.pureToQuantumDistance, true);
  assert.equal(p.claimedRecordIndependentlyEstablished, false);
});

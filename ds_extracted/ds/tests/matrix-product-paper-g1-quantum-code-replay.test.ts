import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG1QuantumCode } from '../src/research/matrix-product-paper-g1-quantum-code.js';
import { verifyMatrixProductPaperG1QuantumCode } from '../src/research/matrix-product-paper-g1-quantum-code-replay.js';
test('independent published G1 Vandermonde reconstruction and shortened code rank replay', () => {
  const p = certifyMatrixProductPaperG1QuantumCode(20000),
    a = verifyMatrixProductPaperG1QuantumCode(p, 20000, 20000);
  assert.equal(a.status, 'verified-published-matrix-product-G1-quantum-code');
  assert.equal(a.certificate?.quantumDimension, 4);
  assert.equal(a.certificate?.exactQuantumDistance, 6);
  assert.equal(a.certificate?.pureToQuantumDistance, true);
  const bad = structuredClone(p);
  bad.generator[0]![0] = 0;
  assert.equal(
    verifyMatrixProductPaperG1QuantumCode(bad, 20000, 20000).status,
    'paper-G1-reconstruction-mismatch',
  );
});

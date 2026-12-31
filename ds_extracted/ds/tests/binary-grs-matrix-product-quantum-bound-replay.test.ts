import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperGrsQuantumParameters } from '../src/research/matrix-product-paper-grs-quantum-parameters.js';
import { verifyBinaryGrsMatrixProductQuantumBound } from '../src/research/binary-grs-matrix-product-quantum-bound-replay.js';
test('independent affine syndrome and Hermitian replay proves actual larger pure [[32,8,10]]_4 code', () => {
  const p = certifyMatrixProductPaperGrsQuantumParameters('G3', 12000),
    a = verifyBinaryGrsMatrixProductQuantumBound(p.request, p.proof, 600000);
  assert.equal(a.status, 'verified-GRS-Hermitian-matrix-product-quantum-distance-bound');
  assert.equal(a.certificate?.quantumDimension, 8);
  assert.equal(a.certificate?.exactQuantumDistance, 10);
  assert.equal(a.certificate?.pureToQuantumDistance, true);
  const bad = structuredClone(p.proof);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.exactQuantumDistance = 11;
  assert.equal(
    verifyBinaryGrsMatrixProductQuantumBound(p.request, bad, 600000).status,
    'proof-mismatch',
  );
});

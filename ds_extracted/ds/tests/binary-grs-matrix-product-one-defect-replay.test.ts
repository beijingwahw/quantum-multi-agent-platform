import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperGrsQuantumParameters } from '../src/research/matrix-product-paper-grs-quantum-parameters.js';
import { findBinaryGrsMatrixProductOneDefectWitness } from '../src/research/binary-grs-matrix-product-one-defect-witness.js';
import { verifyBinaryGrsMatrixProductOneDefectWitness } from '../src/research/binary-grs-matrix-product-one-defect-replay.js';
test('independent analytic GRS parity replay closes G2 classical distance and rejects changed exceptional coefficient', () => {
  const r = certifyMatrixProductPaperGrsQuantumParameters('G2', 2000).request,
    p = findBinaryGrsMatrixProductOneDefectWitness(r, 150000),
    a = verifyBinaryGrsMatrixProductOneDefectWitness(r, p, 100000, 150000);
  assert.equal(a.status, 'verified-matrix-product-one-defect-upper-witness');
  assert.equal(a.certificate?.exactClassicalDistance, 9);
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing witness');
  bad.certificate.witness.exceptionalCoefficient ^= 1;
  assert.equal(
    verifyBinaryGrsMatrixProductOneDefectWitness(r, bad, 100000, 150000).status,
    'proof-mismatch',
  );
});

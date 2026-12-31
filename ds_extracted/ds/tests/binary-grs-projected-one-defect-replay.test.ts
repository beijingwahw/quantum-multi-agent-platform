import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchBinaryGrsProjectedOneDefectWitness } from '../src/research/binary-grs-projected-one-defect-search.js';
import { verifyBinaryGrsProjectedOneDefectWitness } from '../src/research/binary-grs-projected-one-defect-replay.js';
import { certifyMatrixProductPaperGrsQuantumParameters } from '../src/research/matrix-product-paper-grs-quantum-parameters.js';
test('independent polynomial interpolation replays projected one-defect witness without inferring absence', () => {
  const code = certifyMatrixProductPaperGrsQuantumParameters('G2', 2000).request,
    r = { code, maxDistinctSupports: 1287, sampleSeed: null },
    p = searchBinaryGrsProjectedOneDefectWitness(r),
    a = verifyBinaryGrsProjectedOneDefectWitness(r, p);
  assert.equal(a.status, 'verified-binary-GRS-projected-one-defect-upper-witness');
  assert.equal(a.certificate?.classicalDistanceUpperBound, 9);
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing witness');
  bad.certificate.witness.product[0] = bad.certificate.witness.product[0]! ^ 1;
  assert.equal(verifyBinaryGrsProjectedOneDefectWitness(r, bad).status, 'proof-mismatch');
});

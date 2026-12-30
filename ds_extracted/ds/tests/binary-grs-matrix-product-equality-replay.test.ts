import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyBinaryGrsMatrixProductEquality } from '../src/research/binary-grs-matrix-product-equality-criterion.js';
import { verifyBinaryGrsMatrixProductEquality } from '../src/research/binary-grs-matrix-product-equality-replay.js';
import { certifyMatrixProductPaperGrsQuantumParameters } from '../src/research/matrix-product-paper-grs-quantum-parameters.js';
test('independent analytic GRS dual and half assignment census reproduces larger G3 strict bound', () => {
  const paper = certifyMatrixProductPaperGrsQuantumParameters('G3', 12000),
    p = certifyBinaryGrsMatrixProductEquality(paper.request),
    v = verifyBinaryGrsMatrixProductEquality(paper.request, p, 600000);
  assert.equal(v.status, 'verified-two-GRS-matrix-product-distance-criterion');
  assert.equal(v.certificate?.minimumSupportsChecked, 11440);
  assert.equal(v.certificate?.exactClassicalDistance, 10);
  assert.equal(v.certificate?.equality, false);
  assert.equal(
    verifyBinaryGrsMatrixProductEquality(paper.request, p, 1).status,
    'GRS-half-assignment-replay-budget-exhausted',
  );
});

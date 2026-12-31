import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchBinaryGrsProjectedOneDefectWitness } from '../src/research/binary-grs-projected-one-defect-search.js';
import { certifyMatrixProductPaperGrsQuantumParameters } from '../src/research/matrix-product-paper-grs-quantum-parameters.js';
test('projected binary syndrome search finds actual G2 one-defect upper witness', () => {
  const code = certifyMatrixProductPaperGrsQuantumParameters('G2', 2000).request,
    p = searchBinaryGrsProjectedOneDefectWitness({
      code,
      maxDistinctSupports: 1287,
      sampleSeed: null,
    });
  assert.equal(p.status, 'certified-projected-one-defect-upper-witness');
  assert.equal(p.certificate?.classicalDistanceUpperBound, 9);
  assert.equal(p.certificate?.witness.product.filter((x) => x !== 0).length, 9);
});

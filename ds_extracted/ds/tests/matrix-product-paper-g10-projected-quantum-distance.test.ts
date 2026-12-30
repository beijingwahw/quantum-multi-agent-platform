import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG10ProjectedQuantumDistance } from '../src/research/matrix-product-paper-g10-projected-quantum-distance.js';
test('published G10 full quantum distance proof withholds at a small support cap instead of claiming an unverified optimum', () => {
  const p = certifyMatrixProductPaperG10ProjectedQuantumDistance(1, 1, 1, 20261230);
  assert.equal(p.status, 'paper-G10-bracket-withheld');
  assert.equal(p.certificate, null);
});

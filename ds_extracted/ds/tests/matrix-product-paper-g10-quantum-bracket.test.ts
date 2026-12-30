import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG10QuantumBracket } from '../src/research/matrix-product-paper-g10-quantum-bracket.js';
test('G10 published generator reconstructs but bounded proof never claims a quantum distance', () => {
  const p = certifyMatrixProductPaperG10QuantumBracket(1);
  assert.equal(p.status, 'paper-G10-distance-bracket-withheld');
  assert.equal(p.certificate, null);
});

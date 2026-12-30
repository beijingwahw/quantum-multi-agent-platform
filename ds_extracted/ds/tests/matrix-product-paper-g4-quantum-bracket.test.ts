import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG4QuantumBracket } from '../src/research/matrix-product-paper-g4-quantum-bracket.js';
test('published G4 GF(25) primitive realization yields verified dimension and a contrary weight-ten logical witness', () => {
  const p = certifyMatrixProductPaperG4QuantumBracket(20000, 1300000);
  assert.equal(p.status, 'certified-published-G4-quantum-distance-bracket');
  assert.equal(p.certificate?.length, 34);
  assert.equal(p.certificate?.quantumDimension, 6);
  assert.equal(p.certificate?.quantumDistanceLowerBound, 10);
  assert.equal(p.certificate?.quantumDistanceUpperBound, 10);
  assert.equal(p.certificate?.exactQuantumDistance, 10);
});

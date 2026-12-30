import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG4QuantumBracket } from '../src/research/matrix-product-paper-g4-quantum-bracket.js';
import { verifyMatrixProductPaperG4QuantumBracket } from '../src/research/matrix-product-paper-g4-quantum-bracket-replay.js';
test('direct independent GF(25) generator coefficients reproduce contrary G4 quantum weight-ten witness', () => {
  const p = certifyMatrixProductPaperG4QuantumBracket(20000, 1300000),
    a = verifyMatrixProductPaperG4QuantumBracket(p);
  assert.equal(a.status, 'verified-published-G4-explicit-quantum-distance');
  assert.equal(a.certificate?.quantumDimension, 6);
  assert.equal(a.certificate?.exactQuantumDistance, 10);
  assert.equal(a.certificate?.fieldOperationPairsCrosschecked, 625);
  assert.equal(a.certificate?.claimedTableDistanceReproduced, false);
  assert.equal(a.certificate?.supportIndices.length, 10);
});

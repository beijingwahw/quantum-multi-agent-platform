import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMatrixProductPaperG4QuantumBracket } from '../src/research/matrix-product-paper-g4-quantum-bracket.js';
import { verifyQuadraticGrsMatrixProductEqualityWitness } from '../src/research/quadratic-grs-matrix-product-equality-witness-replay.js';
test('independent interpolation confirms G4 attained classical distance ten under explicit field convention', () => {
  const p = certifyMatrixProductPaperG4QuantumBracket(20000, 1300000);
  if (!p.certificate) throw new Error('missing G4 certificate');
  const a = verifyQuadraticGrsMatrixProductEqualityWitness(
    p.certificate.request,
    p.certificate.criterion,
  );
  assert.equal(a.status, 'verified-quadratic-GRS-equality-witness');
  assert.equal(a.certificate?.exactClassicalDistance, 10);
  const bad = structuredClone(p.certificate.criterion);
  if (!bad.certificate?.equalityWitness) throw new Error('missing equality witness');
  bad.certificate.equalityWitness.first[0] = 0;
  // Mutate a definitely nonzero coordinate if zero was already present.
  const j = bad.certificate.equalityWitness.first.findIndex((x) => x !== 0);
  bad.certificate.equalityWitness.first[j] = 0;
  assert.equal(
    verifyQuadraticGrsMatrixProductEqualityWitness(p.certificate.request, bad).status,
    'proof-mismatch',
  );
});

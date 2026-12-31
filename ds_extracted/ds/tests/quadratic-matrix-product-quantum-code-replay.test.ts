import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQuadraticMatrixProductQuantumCode } from '../src/research/quadratic-matrix-product-quantum-code.js';
import { verifyQuadraticMatrixProductQuantumCode } from '../src/research/quadratic-matrix-product-quantum-code-replay.js';
test('independent ambient GF(4) census verifies [[4,2,2]] distance and rejects forged quantum distance', () => {
  const r = {
      field: { prime: 2, linear: 1, constant: 1 },
      definingMatrix: [
        [1, 0],
        [1, 1],
      ],
      constituentGenerators: [
        [[1, 1]],
        [
          [1, 0],
          [0, 1],
        ],
      ],
      maxPrefixWords: 20,
      maxConstituentWords: 20,
      maxProductWords: 64,
    },
    p = certifyQuadraticMatrixProductQuantumCode(r),
    a = verifyQuadraticMatrixProductQuantumCode(r, p, 256);
  assert.equal(a.status, 'verified-quadratic-matrix-product-quantum-code');
  assert.equal(a.certificate?.quantumDistance, 2);
  assert.equal(a.certificate?.quantumDimension, 2);
  assert.equal(a.certificate?.ambientWordsEnumerated, 256);
  assert.equal(
    verifyQuadraticMatrixProductQuantumCode(r, p, 255).status,
    'quadratic-ambient-replay-budget-exhausted',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing code proof');
  bad.certificate.quantumDistance = 3;
  assert.equal(verifyQuadraticMatrixProductQuantumCode(r, bad, 256).status, 'proof-mismatch');
});

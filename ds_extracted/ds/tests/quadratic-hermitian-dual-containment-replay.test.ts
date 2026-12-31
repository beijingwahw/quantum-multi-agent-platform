import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQuadraticHermitianDualContainment } from '../src/research/quadratic-hermitian-dual-containment.js';
import { verifyQuadraticHermitianDualContainment } from '../src/research/quadratic-hermitian-dual-containment-replay.js';
test('independent odd-characteristic Hermitian dual basis replay rejects forged containment', () => {
  const r = { field: { prime: 3, linear: 0, constant: 1 }, generator: [[1, 4]] },
    p = certifyQuadraticHermitianDualContainment(r);
  assert.equal(
    verifyQuadraticHermitianDualContainment(r, p).certificate?.hermitianDualContaining,
    true,
  );
  const bad = structuredClone(p);
  bad.certificate.hermitianDualBasis[0]![0] = 0;
  assert.equal(verifyQuadraticHermitianDualContainment(r, bad).status, 'proof-mismatch');
});

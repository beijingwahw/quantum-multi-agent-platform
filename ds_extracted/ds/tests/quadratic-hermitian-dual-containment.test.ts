import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQuadraticHermitianDualContainment } from '../src/research/quadratic-hermitian-dual-containment.js';
test('odd-characteristic quadratic Hermitian dual containment with nontrivial conjugation', () => {
  const p = certifyQuadraticHermitianDualContainment({
    field: { prime: 3, linear: 0, constant: 1 },
    generator: [[1, 4]],
  });
  // Norm(4)=2 over F3, so the line is Hermitian self-dual.
  assert.equal(p.certificate.hermitianDualContaining, true);
  assert.equal(p.certificate.quantumDimension, 0);
  const bad = certifyQuadraticHermitianDualContainment({
    field: { prime: 3, linear: 0, constant: 1 },
    generator: [[1, 1]],
  });
  assert.equal(bad.certificate.hermitianDualContaining, false);
});

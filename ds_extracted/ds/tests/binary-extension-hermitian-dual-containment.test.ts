import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyBinaryExtensionHermitianDualContainment } from '../src/research/binary-extension-hermitian-dual-containment.js';
test('algebraic Hermitian containment and dimension can be proved without enumerating codewords', () => {
  const r = {
      field: { degree: 2, modulus: 0b111 },
      generator: [
        [1, 1, 0, 0],
        [1, 0, 1, 0],
        [0, 1, 0, 1],
      ],
    },
    p = certifyBinaryExtensionHermitianDualContainment(r);
  assert.equal(p.certificate.hermitianDualContaining, true);
  assert.equal(p.certificate.quantumDimension, 2);
  assert.deepEqual(p.certificate.hermitianDualBasis, [[1, 1, 1, 1]]);
  assert.equal(p.certificate.quantumDistanceEstablished, false);
  assert.equal(
    certifyBinaryExtensionHermitianDualContainment({ ...r, generator: [[1, 0]] }).certificate
      .hermitianDualContaining,
    false,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyBinaryExtensionHermitianDualContainment } from '../src/research/binary-extension-hermitian-dual-containment.js';
import { verifyBinaryExtensionHermitianDualContainment } from '../src/research/binary-extension-hermitian-dual-containment-replay.js';
test('independent dual self-orthogonality replay rejects forged basis', () => {
  const r = {
      field: { degree: 2, modulus: 0b111 },
      generator: [
        [1, 1, 0, 0],
        [1, 0, 1, 0],
        [0, 1, 0, 1],
      ],
    },
    p = certifyBinaryExtensionHermitianDualContainment(r),
    a = verifyBinaryExtensionHermitianDualContainment(r, p);
  assert.equal(a.status, 'verified-binary-extension-Hermitian-dual-containment');
  assert.equal(a.certificate?.quantumDimension, 2);
  const bad = structuredClone(p);
  bad.certificate.hermitianDualBasis[0]![0] = 0;
  assert.equal(verifyBinaryExtensionHermitianDualContainment(r, bad).status, 'proof-mismatch');
});

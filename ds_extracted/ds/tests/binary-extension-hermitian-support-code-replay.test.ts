import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyBinaryExtensionHermitianSupportCode } from '../src/research/binary-extension-hermitian-support-code.js';
import { verifyBinaryExtensionHermitianSupportCode } from '../src/research/binary-extension-hermitian-support-code-replay.js';
test('independent shortened code dimension replay certifies quantum support distance and rejects forged logical distance', () => {
  const r = {
      field: { degree: 2, modulus: 0b111 },
      generator: [
        [1, 1, 0, 0],
        [1, 0, 1, 0],
        [0, 1, 0, 1],
      ],
      maxSupportTests: 10,
    },
    p = certifyBinaryExtensionHermitianSupportCode(r),
    a = verifyBinaryExtensionHermitianSupportCode(r, p, 10);
  assert.equal(a.status, 'verified-binary-extension-Hermitian-support-distances');
  assert.equal(a.certificate?.exactQuantumDistance, 2);
  assert.equal(
    verifyBinaryExtensionHermitianSupportCode(r, p, 4).status,
    'Hermitian-shortened-dimension-replay-budget-exhausted',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.exactQuantumDistance = 3;
  assert.equal(verifyBinaryExtensionHermitianSupportCode(r, bad, 10).status, 'proof-mismatch');
});

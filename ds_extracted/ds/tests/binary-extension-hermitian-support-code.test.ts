import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyBinaryExtensionHermitianSupportCode } from '../src/research/binary-extension-hermitian-support-code.js';
test('support kernel distance directly proves pure [[4,2,2]] over GF(4)', () => {
  const r = {
      field: { degree: 2, modulus: 0b111 },
      generator: [
        [1, 1, 0, 0],
        [1, 0, 1, 0],
        [0, 1, 0, 1],
      ],
      maxSupportTests: 10,
    },
    p = certifyBinaryExtensionHermitianSupportCode(r);
  assert.equal(p.status, 'certified-binary-extension-Hermitian-support-distances');
  assert.equal(p.certificate?.hermitianDualContaining, true);
  assert.equal(p.certificate?.quantumDimension, 2);
  assert.equal(p.certificate?.exactClassicalDistance, 2);
  assert.equal(p.certificate?.exactQuantumDistance, 2);
  assert.equal(p.certificate?.pureToQuantumDistance, true);
  assert.deepEqual(p.certificate?.supportTestsByWeight, [4, 1]);
  assert.equal(
    certifyBinaryExtensionHermitianSupportCode({ ...r, maxSupportTests: 4 }).status,
    'Hermitian-support-distance-budget-exhausted',
  );
});

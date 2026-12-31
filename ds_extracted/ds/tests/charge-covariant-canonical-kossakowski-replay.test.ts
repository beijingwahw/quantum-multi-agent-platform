import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeCovariantCanonicalKossakowski } from '../src/research/charge-covariant-canonical-kossakowski.js';
import { verifyChargeCovariantCanonicalKossakowski } from '../src/research/charge-covariant-canonical-kossakowski-replay.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent generator reconstruction verifies amplitude damping and rejects changed Kossakowski positivity', () => {
  const r = {
      dimension: 2,
      charges: [0, 1],
      maxIntegerBits: 128,
      generatorImages: [
        [
          [z(0), z(0)],
          [z(0), z(0)],
        ],
        [
          [z(0), z(-1, 0, 2)],
          [z(0), z(0)],
        ],
        [
          [z(0), z(0)],
          [z(-1, 0, 2), z(0)],
        ],
        [
          [z(1), z(0)],
          [z(0), z(-1)],
        ],
      ],
    },
    p = certifyChargeCovariantCanonicalKossakowski(r);
  assert.equal(
    verifyChargeCovariantCanonicalKossakowski(r, p).certificate?.kossakowskiPositiveSemidefinite,
    true,
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyChargeCovariantCanonicalKossakowski(r, {
      ...p,
      certificate: { ...p.certificate, kossakowskiPositiveSemidefinite: false },
    }).status,
    'proof-mismatch',
  );
});

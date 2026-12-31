import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationCovariance } from '../src/research/charge-conserving-dilation-covariance.js';
import { verifyChargeConservingDilationCovariance } from '../src/research/charge-conserving-dilation-covariance-replay.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent density principal minors and explicit commutators reject false sufficient covariance', () => {
  const jointHamiltonian = Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => z((i === 1 && j === 2) || (i === 2 && j === 1) ? 1 : 0)),
    ),
    coherent = [
      [z(1, 0, 2), z(1, 0, 2)],
      [z(1, 0, 2), z(1, 0, 2)],
    ],
    r = {
      systemCharges: [0, 1],
      environmentCharges: [0, 1],
      jointHamiltonian,
      environmentInitialState: coherent,
      maxIntegerBits: 128,
    },
    p = certifyChargeConservingDilationCovariance(r);
  assert.equal(
    verifyChargeConservingDilationCovariance(r, p).certificate
      ?.reducedCovarianceSufficientConditionEstablished,
    false,
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyChargeConservingDilationCovariance(r, {
      ...p,
      certificate: { ...p.certificate, reducedCovarianceSufficientConditionEstablished: true },
    }).status,
    'proof-mismatch',
  );
});

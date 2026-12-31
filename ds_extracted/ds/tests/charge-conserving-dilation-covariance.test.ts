import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationCovariance } from '../src/research/charge-conserving-dilation-covariance.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('exchange coupling conserves additive charge; charge-coherent environment withholds sufficient condition', () => {
  const jointHamiltonian = Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => z((i === 1 && j === 2) || (i === 2 && j === 1) ? 1 : 0)),
    ),
    r = {
      systemCharges: [0, 1],
      environmentCharges: [0, 1],
      jointHamiltonian,
      environmentInitialState: [
        [z(1), z(0)],
        [z(0), z(0)],
      ],
      maxIntegerBits: 128,
    };
  assert.equal(
    certifyChargeConservingDilationCovariance(r).certificate
      ?.reducedCovarianceSufficientConditionEstablished,
    true,
  );
  const coherent = [
    [z(1, 0, 2), z(1, 0, 2)],
    [z(1, 0, 2), z(1, 0, 2)],
  ];
  const p = certifyChargeConservingDilationCovariance({ ...r, environmentInitialState: coherent });
  assert.equal(p.certificate?.jointChargeConserved, true);
  assert.equal(p.certificate?.reducedCovarianceSufficientConditionEstablished, false);
});

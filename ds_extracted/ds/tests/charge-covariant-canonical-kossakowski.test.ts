import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeCovariantCanonicalKossakowski } from '../src/research/charge-covariant-canonical-kossakowski.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('amplitude damping canonical charge covariance permits negative instantaneous rate without claiming full CP dynamics', () => {
  // L(E_11)=gamma(E_00-E_11), L(E_01)=-gamma/2 E_01.
  for (const gamma of [1, -1]) {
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
            [z(0), z(-gamma, 0, 2)],
            [z(0), z(0)],
          ],
          [
            [z(0), z(0)],
            [z(-gamma, 0, 2), z(0)],
          ],
          [
            [z(gamma), z(0)],
            [z(0), z(-gamma)],
          ],
        ],
      },
      p = certifyChargeCovariantCanonicalKossakowski(r);
    assert.equal(p.certificate?.chargeCovarianceEstablished, true);
    assert.equal(p.certificate?.kossakowskiPositiveSemidefinite, gamma === 1);
    assert.equal(p.certificate?.fullPhysicalEvolutionEstablished, false);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingSdp } from '../src/research/complex-dephasing-sdp-certificate.js';
const z = (n: number, d = 1, im = 0) => ({
    realNumerator: n,
    imaginaryNumerator: im,
    denominator: d,
  }),
  f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complex frustrated triangle cell has exact SDP optimum from rational rank-two Gram and dual', () => {
  // Phase twist of B=X with isolated fourth vertex, using diagonal (1,i,1,1).
  const M = [
    [z(1), z(0, 2, 1), z(-1, 2), z(0)],
    [z(0, 2, -1), z(1), z(0, 2, -1), z(0)],
    [z(-1, 2), z(0, 2, 1), z(1), z(0)],
    [z(0), z(0), z(0), z(1)],
  ];
  const p = certifyComplexDephasingSdp({
    weightedCorrelation: M,
    primalCorrelation: M,
    dualDiagonal: [f(3, 2), f(3, 2), f(3, 2), f(1)],
    maxIntegerBits: 128,
  });
  assert.equal(p.status, 'certified-exact-complex-dephasing-cell-optimum');
  assert.deepEqual(p.certificate?.exactOptimum, f(11, 32));
  assert.equal(p.certificate?.primalRank, 3);
  assert.equal(p.certificate?.unrestrictedCellRecoveryOptimalityEstablished, true);
  assert.equal(p.certificate?.hardwareRecoveryExecuted, false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingSdp } from '../src/research/complex-dephasing-sdp-certificate.js';
import { verifyComplexDephasingSdp } from '../src/research/complex-dephasing-sdp-certificate-replay.js';
const z = (n: number, d = 1, im = 0) => ({
    realNumerator: n,
    imaginaryNumerator: im,
    denominator: d,
  }),
  f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('independent complex SDP replay proves exact cell optimum and rejects forged dual fidelity', () => {
  const M = [
      [z(1), z(0, 2, 1), z(-1, 2), z(0)],
      [z(0, 2, -1), z(1), z(0, 2, -1), z(0)],
      [z(-1, 2), z(0, 2, 1), z(1), z(0)],
      [z(0), z(0), z(0), z(1)],
    ],
    r = {
      weightedCorrelation: M,
      primalCorrelation: M,
      dualDiagonal: [f(3, 2), f(3, 2), f(3, 2), f(1)],
      maxIntegerBits: 128,
    },
    p = certifyComplexDephasingSdp(r),
    a = verifyComplexDephasingSdp(r, p);
  assert.equal(a.status, 'verified-complex-dephasing-SDP-certificate');
  assert.deepEqual(a.certificate?.exactOptimum, f(11, 32));
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.dualFidelityUpperBound = f(1, 4);
  assert.equal(verifyComplexDephasingSdp(r, bad).status, 'proof-mismatch');
});

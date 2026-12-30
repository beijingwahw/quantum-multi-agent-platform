import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchComplexDephasingSdpWitnesses } from '../src/research/complex-dephasing-sdp-witness-search.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('automatic exact witness search closes complex frustrated triangle SDP optimum', () => {
  const M = [
      [z(1), z(0, 2, 1), z(-1, 2), z(0)],
      [z(0, 2, -1), z(1), z(0, 2, -1), z(0)],
      [z(-1, 2), z(0, 2, 1), z(1), z(0)],
      [z(0), z(0), z(0), z(1)],
    ],
    p = searchComplexDephasingSdpWitnesses({
      weightedCorrelation: M,
      dyadicDualBits: 4,
      maxPrimalPhaseAssignments: 64,
      maxDualPsdChecks: 100,
      maxIntegerBits: 128,
    });
  assert.equal(p.status, 'certified-searched-complex-dephasing-SDP-optimum');
  assert.deepEqual(p.certificate?.exactOptimum, { numerator: '11', denominator: '32' });
  assert.equal(p.certificate?.unrestrictedOptimumEstablished, true);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFinitePassivePhotonNumberObstruction } from '../src/research/finite-passive-photon-number-obstruction.js';
import { verifyFinitePassivePhotonNumberObstruction } from '../src/research/finite-passive-photon-number-obstruction-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
test('column unitarity and local number response replay validate resource-cutoff XOR obstruction', () => {
  const r = {
    inputBits: [
      { zero: [0], one: [1] },
      { zero: [0], one: [1] },
    ],
    fixedAuxiliaryOccupations: [],
    modeUnitary: [
      [z(3, 5), z(0, 5, 4)],
      [z(0, 5, 4), z(3, 5)],
    ],
    readoutMode: 0,
    targetTruthTable: [0, 1, 1, 0] as const,
    maxPhotonCutoff: 2,
    maxInputWords: 4,
    maxIntegerBits: 128,
  };
  const p = certifyFinitePassivePhotonNumberObstruction(r),
    v = verifyFinitePassivePhotonNumberObstruction(r, p);
  assert.equal(v.status, 'verified-finite-passive-Fock-number-obstruction');
  assert.deepEqual(v.certificate?.networkIndependentWorstFaceMeanTraceDistanceLowerBound, {
    numerator: '1',
    denominator: '4',
  });
  const bad = structuredClone(p);
  bad.certificate!.verifiedTotalPhotonCutoff++;
  assert.equal(verifyFinitePassivePhotonNumberObstruction(r, bad).status, 'proof-mismatch');
});

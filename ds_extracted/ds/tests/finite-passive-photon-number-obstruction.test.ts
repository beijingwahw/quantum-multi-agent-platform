import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFinitePassivePhotonNumberObstruction } from '../src/research/finite-passive-photon-number-obstruction.js';
const z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d });
test('independent single-rail XOR readout under exact rational passive unitary has trace-distance obstruction', () => {
  const r = {
    inputBits: [
      { zero: [0], one: [1] },
      { zero: [0], one: [1] },
    ],
    fixedAuxiliaryOccupations: [],
    modeUnitary: [
      [z(3, 5), z(4, 5)],
      [z(-4, 5), z(3, 5)],
    ],
    readoutMode: 0,
    targetTruthTable: [0, 1, 1, 0] as const,
    maxPhotonCutoff: 2,
    maxInputWords: 4,
    maxIntegerBits: 128,
  };
  const p = certifyFinitePassivePhotonNumberObstruction(r);
  assert.equal(p.status, 'certified-finite-passive-Fock-number-obstruction');
  assert.equal(p.certificate?.verifiedTotalPhotonCutoff, 2);
  assert.deepEqual(p.certificate?.networkIndependentWorstFaceMeanTraceDistanceLowerBound, {
    numerator: '1',
    denominator: '4',
  });
  assert.deepEqual(p.certificate?.rows[3]?.outputPhotonExpectation, {
    numerator: '1',
    denominator: '1',
  });
  assert.equal(
    certifyFinitePassivePhotonNumberObstruction({ ...r, maxPhotonCutoff: 1 }).status,
    'passive-Fock-cutoff-budget-withheld',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFinitePassiveNumberCumulantObstruction } from '../src/research/finite-passive-number-cumulant-obstruction.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d }),
  z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d });
const zero = [
    { photons: 0, probability: f(1, 2) },
    { photons: 4, probability: f(1, 2) },
  ],
  one = [{ photons: 2, probability: f(1) }];
test('same mean binomial-like number populations still exhibit fourth cumulant XOR obstruction', () => {
  const r = {
    inputBits: [
      { zero: [zero], one: [one] },
      { zero: [zero], one: [one] },
    ],
    fixedAuxiliary: [],
    modeUnitary: [
      [z(3, 5), z(4, 5)],
      [z(-4, 5), z(3, 5)],
    ],
    readoutMode: 0,
    targetZero: zero,
    targetOne: one,
    targetTruthTable: [0, 1, 1, 0] as const,
    maxPhotonCutoff: 8,
    maxInputWords: 4,
    maxIntegerBits: 128,
  };
  const p = certifyFinitePassiveNumberCumulantObstruction(r);
  assert.equal(p.status, 'certified-finite-passive-fourth-number-cumulant-obstruction');
  assert.equal(p.certificate?.allModeMeansEqualTarget, true);
  assert.deepEqual(p.certificate?.networkIndependentWorstFaceMeanTraceDistanceLowerBound, {
    numerator: '1',
    denominator: '28',
  });
  assert.deepEqual(
    p.certificate?.targetMoments.map((x) => x.fourthNumberCumulant),
    [
      { numerator: '-2', denominator: '1' },
      { numerator: '-6', denominator: '1' },
    ],
  );
});

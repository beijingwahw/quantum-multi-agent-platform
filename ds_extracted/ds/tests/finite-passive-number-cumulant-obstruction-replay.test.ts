import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFinitePassiveNumberCumulantObstruction } from '../src/research/finite-passive-number-cumulant-obstruction.js';
import { verifyFinitePassiveNumberCumulantObstruction } from '../src/research/finite-passive-number-cumulant-obstruction-replay.js';
const f = (n: number, d = 1) => ({ numerator: n, denominator: d }),
  z = (n: number, d = 1, im = 0) => ({ realNumerator: n, imaginaryNumerator: im, denominator: d });
const zero = [
    { photons: 0, probability: f(1, 2) },
    { photons: 4, probability: f(1, 2) },
  ],
  one = [{ photons: 2, probability: f(1) }];
test('direct factorial moment expansion independently confirms fourth cumulant obstruction and cutoff', () => {
  const r = {
    inputBits: [
      { zero: [zero], one: [one] },
      { zero: [zero], one: [one] },
    ],
    fixedAuxiliary: [],
    modeUnitary: [
      [z(3, 5), z(0, 5, 4)],
      [z(0, 5, 4), z(3, 5)],
    ],
    readoutMode: 0,
    targetZero: zero,
    targetOne: one,
    targetTruthTable: [0, 1, 1, 0] as const,
    maxPhotonCutoff: 8,
    maxInputWords: 4,
    maxIntegerBits: 128,
  };
  const p = certifyFinitePassiveNumberCumulantObstruction(r),
    v = verifyFinitePassiveNumberCumulantObstruction(r, p);
  assert.equal(v.status, 'verified-finite-passive-fourth-number-cumulant-obstruction');
  assert.deepEqual(v.certificate?.networkIndependentWorstFaceMeanTraceDistanceLowerBound, {
    numerator: '1',
    denominator: '28',
  });
  const bad = structuredClone(p);
  bad.certificate!.rows[0]!.factorialSecondMoment.numerator = '0';
  assert.equal(verifyFinitePassiveNumberCumulantObstruction(r, bad).status, 'proof-mismatch');
});

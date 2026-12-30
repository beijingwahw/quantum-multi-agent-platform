import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactPassiveMidpoint } from '../src/research/exact-passive-midpoint.js';
import { certifyPassiveMidpointLoss } from '../src/research/passive-midpoint-loss-ledger.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const s = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator: String(realNumerator),
  imaginaryNumerator: String(imaginaryNumerator),
  denominator: String(denominator),
});
const r = {
  transport: [
    [c(0), c(1)],
    [c(1), c(0)],
  ],
  dissipationFactor: [[c(1), c(0)]],
  stepNumerator: 1,
  stepDenominator: 1,
  maxRationalBits: 256,
  maxWork: 10000,
};
test('noncommuting factored loss and transport produce exact midpoint contraction and loss Gram', () => {
  const result = certifyExactPassiveMidpoint(r);
  assert.equal(result.status, 'certified');
  assert.deepEqual(result.certificate?.propagator, [
    [s(1, 0, 7), s(0, -4, 7)],
    [s(0, -4, 7), s(5, 0, 7)],
  ]);
  assert.deepEqual(result.certificate?.lossMap, [[s(4, 0, 7), s(0, -2, 7)]]);
  assert.deepEqual(result.certificate?.lossWeight, { numerator: '2', denominator: '1' });
  assert.deepEqual(result.certificate?.lossGram, [
    [s(32, 0, 49), s(0, -16, 49)],
    [s(0, 16, 49), s(8, 0, 49)],
  ]);
});
test('lossless transport has exactly zero dissipation and non-Hermitian inputs fail', () => {
  const result = certifyExactPassiveMidpoint({ ...r, dissipationFactor: [] });
  assert.deepEqual(result.certificate?.propagator, [
    [s(3, 0, 5), s(0, -4, 5)],
    [s(0, -4, 5), s(3, 0, 5)],
  ]);
  assert.deepEqual(result.certificate?.lossGram, [
    [s(0), s(0)],
    [s(0), s(0)],
  ]);
  assert.throws(
    () =>
      certifyExactPassiveMidpoint({
        ...r,
        transport: [
          [c(0), c(1)],
          [c(0), c(0)],
        ],
      }),
    /Hermitian/,
  );
  assert.equal(certifyExactPassiveMidpoint({ ...r, maxWork: 1 }).status, 'work-budget-exhausted');
});

test('all-input propagator columns independently replay existing exact trajectory solver', () => {
  const exact = certifyExactPassiveMidpoint(r);
  for (let i = 0; i < 2; i++) {
    const trajectory = certifyPassiveMidpointLoss({
      initial: Array.from({ length: 2 }, (_, j) => c(i === j ? 1 : 0)),
      steps: [
        {
          duration: { numerator: 1, denominator: 1 },
          hamiltonian: r.transport,
          lossFactor: r.dissipationFactor,
        },
      ],
      maxRationalBits: r.maxRationalBits,
      maxWork: r.maxWork,
    });
    assert.deepEqual(
      trajectory.trajectory?.endpoint,
      exact.certificate?.propagator.map((row) => row[i]),
    );
    const gram = exact.certificate?.lossGram[i]?.[i];
    assert.deepEqual(trajectory.trajectory?.totalLostSquaredNorm, {
      numerator: gram?.realNumerator,
      denominator: gram?.denominator,
    });
  }
});

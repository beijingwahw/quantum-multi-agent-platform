import assert from 'node:assert/strict';
import { it } from 'node:test';
import { estimateMagicProxy, estimateAnticommutingMagicWitness } from '../src/index.js';
it('reports a bounded measurement proxy and labels sparse budgets', () => {
  const x = estimateMagicProxy([0.1, 0.3, 0.2, 0.4, 0.2, 0.3, 0.1, 0.2], 64);
  assert.equal(x.status, 'estimate');
  assert.equal(x.measuredPaulis, 8);
  assert.ok(x.standardError > 0);
  assert.equal(estimateMagicProxy([0.1, 0.2], 64).status, 'insufficient-budget');
});
it('rejects values that cannot be Pauli expectation magnitudes', () => {
  assert.throws(() => estimateMagicProxy([1.1], 1), /Expectations/);
  assert.throws(() => estimateMagicProxy([], 1), /Expectations/);
});

it('witnesses nonstabilizerness only with a shot-controlled anticommuting pair', () => {
  const t = estimateAnticommutingMagicWitness([
    { pauli: 'X', plus: 854, minus: 146 },
    { pauli: 'Y', plus: 854, minus: 146 },
  ]);
  assert.equal(t.status, 'witnessed');
  assert.deepEqual(t.bestPair, ['X', 'Y']);
  assert.ok(t.lowerMagnitudeSum! > 1);
  const stabilizer = estimateAnticommutingMagicWitness([
    { pauli: 'X', plus: 1000, minus: 0 },
    { pauli: 'Y', plus: 500, minus: 500 },
  ]);
  assert.equal(stabilizer.status, 'inconclusive');
  assert.equal(
    estimateAnticommutingMagicWitness([
      { pauli: 'X', plus: 9, minus: 1 },
      { pauli: 'Y', plus: 9, minus: 1 },
    ]).status,
    'inconclusive',
  );
  const commuting = estimateAnticommutingMagicWitness([
    { pauli: 'XX', plus: 1000, minus: 0 },
    { pauli: 'ZZ', plus: 1000, minus: 0 },
  ]);
  assert.equal(commuting.status, 'inconclusive');
  assert.equal(commuting.testedPairs, 0);
  assert.equal(commuting.bestPair, null);
});

it('rejects duplicate observables and malformed raw counts', () => {
  assert.throws(
    () =>
      estimateAnticommutingMagicWitness([
        { pauli: 'X', plus: 1, minus: 0 },
        { pauli: 'X', plus: 0, minus: 1 },
      ]),
    /distinct/,
  );
  assert.throws(
    () =>
      estimateAnticommutingMagicWitness([{ pauli: 'X', plus: Number.MAX_SAFE_INTEGER, minus: 1 }]),
    /safe nonnegative integers/,
  );
  assert.throws(
    () => estimateAnticommutingMagicWitness([{ pauli: 'X', plus: 0, minus: 0 }]),
    /positive shots/,
  );
});

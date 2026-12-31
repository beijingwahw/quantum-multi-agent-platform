import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyErasureCnotKraus,
  compareErasureCnotKrausProbe,
  type ErasureCnotKrausModel,
} from '../src/research/erasure-logical-cnot-kraus.js';
const model = (nums: number[], den = 100): ErasureCnotKrausModel => ({
  contextId: 'logical-CNOT',
  orderedQubits: ['control', 'target'],
  rates: nums.map((numerator) => ({ numerator, denominator: den })),
  maxRationalBits: 256,
});
const frac = (numerator: number, denominator = 1) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
const basis = (i: number) =>
  Array.from({ length: 4 }, (_, j) => ({
    realNumerator: j === i ? 1 : 0,
    imaginaryNumerator: 0,
    denominator: 1,
  }));
test('mean trace one cannot mask a Bell eigenvalue over one', () => {
  const unbalanced = certifyErasureCnotKraus(model([98, 0, 1, 0, 0, 0]));
  assert.deepEqual(unbalanced.effect, { II: frac(1), XX: frac(1, 50), ZZ: frac(0) });
  assert.equal(unbalanced.status, 'trace-increasing-invalid');
  assert.equal(unbalanced.cpCompletionExists, false);
  assert.deepEqual(
    unbalanced.bellSpectrum.map((e) => e.mass),
    [frac(51, 50), frac(49, 50), frac(51, 50), frac(49, 50)],
  );
  assert.throws(
    () => compareErasureCnotKrausProbe(model([98, 0, 1, 0, 0, 0]), basis(0), basis(0)),
    /trace-increasing/,
  );
});
test('balanced coefficients are TP and partial fit exposes the remaining Bell deficits', () => {
  const balanced = certifyErasureCnotKraus(model([84, 1, 1, 2, 2, 1]));
  assert.equal(balanced.tracePreserving, true);
  assert.deepEqual(balanced.effect, { II: frac(1), XX: frac(0), ZZ: frac(0) });
  const partial = certifyErasureCnotKraus(model([80, 0, 5, 0, 0, 0]));
  assert.equal(partial.status, 'trace-nonincreasing-partial');
  assert.deepEqual(
    partial.bellSpectrum.map((x) => x.deficit),
    [frac(0), frac(1, 5), frac(0), frac(1, 5)],
  );
  assert.equal(partial.cpCompletionExists, true);
  assert.equal(partial.physicalResidualIdentified, false);
});
test('grouped SWAP Kraus is not the same as its diagonal Pauli twirl', () => {
  const got = compareErasureCnotKrausProbe(model([96, 1, 0, 0, 0, 0]), basis(1), basis(2));
  assert.deepEqual(got.groupedEvent, frac(1, 25));
  assert.deepEqual(got.twirledEvent, frac(1, 50));
  assert.deepEqual(got.traceDistanceLowerBound, frac(1, 50));
  assert.deepEqual(got.groupedSurvival, frac(1));
  assert.deepEqual(got.twirledSurvival, frac(1));
  const partial = compareErasureCnotKrausProbe(model([80, 0, 5, 0, 0, 0]), basis(1), basis(2));
  assert.equal(partial.traceDistanceLowerBound, null);
  assert.throws(
    () =>
      compareErasureCnotKrausProbe(
        model([96, 1, 0, 0, 0, 0]),
        [{ realNumerator: 1, imaginaryNumerator: 1, denominator: 1 }, ...basis(0).slice(1)],
        basis(0),
      ),
    /normalized/,
  );
});

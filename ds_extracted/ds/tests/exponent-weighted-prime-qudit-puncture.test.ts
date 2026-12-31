import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveExponentWeightedPrimeQuditPuncture } from '../src/research/exponent-weighted-prime-qudit-puncture.js';
import { verifyExponentWeightedPrimeQuditPuncture } from '../src/research/exponent-weighted-prime-qudit-puncture-replay.js';
test('bounded p=7 affine degree-one basis with quadratic exponents independently verifies weighted puncture and distinct input cube classes', () => {
  const r = {
    prime: 7,
    rows: [Array<number>(7).fill(1), Array.from({ length: 7 }, (_, i) => i)],
    exponents: Array.from({ length: 7 }, (_, i) => (i * i + 1) % 7),
    punctures: [0],
  };
  const e = deriveExponentWeightedPrimeQuditPuncture(r);
  assert.equal(e.physicalInputs, 6);
  assert.equal(e.logicalOutputs, 1);
  assert.equal(e.distanceAtLeastTwo, true);
  assert.deepEqual(e.logicalCubicExponents, [6]);
  assert.equal(e.logicalNormalizationRoots[0], 3);
  assert.deepEqual(e.inputTypeClasses, [
    { representative: 2, count: 4 },
    { representative: 3, count: 2 },
  ]);
  assert.equal(verifyExponentWeightedPrimeQuditPuncture(r, e).valid, true);
  const altered = structuredClone(e);
  altered.basisTransform[0]![0] = 0;
  assert.equal(verifyExponentWeightedPrimeQuditPuncture(r, altered).valid, false);
  assert.throws(
    () => deriveExponentWeightedPrimeQuditPuncture({ ...r, punctures: [1] }),
    /cube output class/,
  );
  const exponents = [...r.exponents];
  exponents[1] = 1;
  assert.throws(
    () => deriveExponentWeightedPrimeQuditPuncture({ ...r, exponents }),
    /orthogonality/,
  );
});

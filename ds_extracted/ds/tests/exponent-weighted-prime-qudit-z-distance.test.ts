import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExponentWeightedPrimeQuditZDistance } from '../src/research/exponent-weighted-prime-qudit-z-distance.js';
import { verifyExponentWeightedPrimeQuditZDistance } from '../src/research/exponent-weighted-prime-qudit-z-distance-replay.js';
const code = {
  prime: 7,
  rows: [Array<number>(7).fill(1), Array.from({ length: 7 }, (_, i) => i)],
  exponents: Array.from({ length: 7 }, (_, i) => (i * i + 1) % 7),
  punctures: [0],
};
test('small weighted prime qudit exact Z distance uses basis vs independent rank augmentation, and bounded refusal never overclaims', () => {
  const r = { code, cutoff: 2, maxSupportChecks: 100, maxEliminationWork: 100000 };
  const e = certifyExponentWeightedPrimeQuditZDistance(r);
  assert.equal(e.status, 'weighted-Z-distance-exact');
  assert.equal(e.distanceLowerBound, 2);
  assert.equal(e.distanceUpperBound, 2);
  assert.equal(verifyExponentWeightedPrimeQuditZDistance(r, e).valid, true);
  const lower = { ...r, cutoff: 1 },
    l = certifyExponentWeightedPrimeQuditZDistance(lower);
  assert.equal(l.status, 'weighted-Z-distance-lower-bound');
  assert.equal(l.distanceLowerBound, 2);
  assert.equal(l.distanceUpperBound, null);
  assert.equal(verifyExponentWeightedPrimeQuditZDistance(lower, l).valid, true);
  const small = { ...r, maxSupportChecks: 1 },
    s = certifyExponentWeightedPrimeQuditZDistance(small);
  assert.equal(s.status, 'weighted-Z-distance-work-exhausted');
  assert.equal(s.distanceLowerBound, 1);
  assert.equal(verifyExponentWeightedPrimeQuditZDistance(small, s).valid, true);
  assert.equal(
    verifyExponentWeightedPrimeQuditZDistance(r, { ...e, distanceLowerBound: 3 }).valid,
    false,
  );
});

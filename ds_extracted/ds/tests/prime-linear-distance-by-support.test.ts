import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPrimeLinearDistanceBySupport } from '../src/research/prime-linear-distance-by-support.js';
test('complement-rank certificate proves binary repetition distance and rejects insufficient support budget', () => {
  const r = { prime: 2, generator: [[1, 1, 1]], maxSupportTests: 7 },
    p = certifyPrimeLinearDistanceBySupport(r);
  assert.equal(p.status, 'certified-prime-linear-minimum-distance');
  assert.equal(p.certificate?.exactDistance, 3);
  assert.deepEqual(p.certificate?.supportTestsByWeight, [3, 3, 1]);
  assert.equal(
    certifyPrimeLinearDistanceBySupport({ ...r, maxSupportTests: 6 }).status,
    'linear-distance-support-budget-exhausted',
  );
});
test('prime ternary two-row generator has distance two', () => {
  const p = certifyPrimeLinearDistanceBySupport({
    prime: 3,
    generator: [
      [1, 0, 1],
      [0, 1, 1],
    ],
    maxSupportTests: 7,
  });
  assert.equal(p.certificate?.exactDistance, 2);
  assert.equal(p.certificate?.complementRank, 1);
});

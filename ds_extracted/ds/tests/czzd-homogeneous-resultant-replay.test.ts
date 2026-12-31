import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdHomogeneousModularResultant } from '../src/research/czzd-homogeneous-modular-resultant.js';
import { verifyCzzdHomogeneousModularResultant } from '../src/research/czzd-homogeneous-resultant-replay.js';
test('independent determinant DP and gcd agree for finite and infinite common roots, reject forged result', () => {
  for (const r of [
    { first: [1, 0], second: [2, 0] },
    { first: [1, 2, 1], second: [1, 1] },
    { first: [1, 0, 1], second: [1, 1] },
    { first: [0, 0], second: [1, 0] },
    { first: [1, 2, 3, 4], second: [5, 6, 7] },
  ]) {
    const p = certifyCzzdHomogeneousModularResultant(r);
    assert.equal(
      verifyCzzdHomogeneousModularResultant(r, p, 1000).status,
      'verified-finite-field-homogeneous-resultant',
    );
  }
  const r = { first: [1, 0], second: [0, 1] },
    p = certifyCzzdHomogeneousModularResultant(r);
  assert.equal(
    verifyCzzdHomogeneousModularResultant(r, p, 1).status,
    'determinant-replay-budget-exhausted',
  );
  p.certificate.resultant = 0;
  assert.equal(verifyCzzdHomogeneousModularResultant(r, p, 1000).status, 'proof-mismatch');
});

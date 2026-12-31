import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCssXzDualityPermutation } from '../src/research/css-xz-duality-search.js';
import { verifyCssXzDualityPermutation } from '../src/research/css-dual-sector-distance-proof.js';
test('bounded coordinate search discovers a nonidentity row-space exchange and withholds on capped search', () => {
  const r = {
    qubits: 4,
    xChecks: ['1100'],
    zChecks: ['0011'],
    maximumSearchNodes: 100,
    maximumRankWork: 10000,
  };
  const p = searchCssXzDualityPermutation(r);
  assert.equal(p.status, 'verified-css-xz-duality-witness-found');
  if (!p.certificate) return;
  assert.deepEqual(
    verifyCssXzDualityPermutation(r, p.certificate.permutation),
    p.certificate.verified,
  );
  assert.notDeepEqual(p.certificate.permutation, [0, 1, 2, 3]);
  assert.equal(
    searchCssXzDualityPermutation({ ...r, maximumSearchNodes: 1 }).status,
    'css-xz-duality-search-withheld',
  );
  assert.equal(
    searchCssXzDualityPermutation({ ...r, zChecks: [] }).status,
    'css-xz-duality-witness-not-found',
  );
});

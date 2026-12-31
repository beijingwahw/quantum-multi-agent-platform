import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCssDualSectorDistanceProof } from '../src/research/css-dual-sector-distance-search.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  qubits: 7,
  xChecks: h,
  zChecks: h,
  xzDualityPermutation: [0, 1, 2, 3, 4, 5, 6],
  provedSector: 'X' as const,
  initialWeightCutoff: 7,
  maximumNodes: 10000,
  maximumRounds: 8,
};
test('witness-guided single-sector search independently certifies full CSS distance through verified duality', () => {
  const p = searchCssDualSectorDistanceProof(r);
  assert.equal(p.status, 'verified-css-dual-sector-distance-search');
  assert.equal(p.certificate?.verified.status, 'verified-exact-css-dual-sector-distance');
  assert.equal(p.certificate?.verified.lowerBound, 3);
  assert.equal(p.attempts.filter((x) => x.status === 'proved').length, 1);
  assert.equal(
    searchCssDualSectorDistanceProof({ ...r, maximumRounds: 1 }).status,
    'css-dual-sector-distance-search-withheld',
  );
  assert.throws(
    () => searchCssDualSectorDistanceProof({ ...r, xzDualityPermutation: [1, 0, 2, 3, 4, 5, 6] }),
    /exchange both/,
  );
});

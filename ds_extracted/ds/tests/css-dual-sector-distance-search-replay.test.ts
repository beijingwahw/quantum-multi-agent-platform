import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCssDualSectorDistanceProof } from '../src/research/css-dual-sector-distance-search.js';
import { verifyCssDualSectorDistanceSearch } from '../src/research/css-dual-sector-distance-search-replay.js';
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
test('single-sector adaptive duality proof and intermediate witness progression independently replay', () => {
  const p = searchCssDualSectorDistanceProof(r);
  assert.equal(
    verifyCssDualSectorDistanceSearch(r, p).status,
    'verified-css-dual-sector-distance-search-replay',
  );
  if (!p.certificate) return;
  const q = {
    ...p,
    attempts: p.attempts.map((a, i) => (i === 0 ? { ...a, witness: '0000000' } : a)),
  };
  assert.equal(verifyCssDualSectorDistanceSearch(r, q).status, 'proof-mismatch');
  assert.equal(
    verifyCssDualSectorDistanceSearch({ ...r, maximumRounds: 1 }, p).status,
    'proof-mismatch',
  );
});

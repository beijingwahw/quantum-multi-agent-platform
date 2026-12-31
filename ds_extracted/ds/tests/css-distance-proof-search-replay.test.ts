import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCssDistanceProofBracket } from '../src/research/css-distance-proof-search.js';
import { verifyCssDistanceProofSearch } from '../src/research/css-distance-proof-search-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  qubits: 7,
  xChecks: h,
  zChecks: h,
  initialWeightCutoff: 7,
  maximumNodesPerSector: 10000,
  maximumRoundsPerSector: 8,
  maximumDerivedCheckPairs: 8,
  maximumUniformPackingDenominator: 4,
};
test('independent adaptive witness replay certifies final bracket and rejects corrupted intermediate evidence', () => {
  const p = searchCssDistanceProofBracket(r);
  assert.equal(
    verifyCssDistanceProofSearch(r, p).status,
    'verified-css-adaptive-distance-proof-search',
  );
  if (!p.certificate) return;
  const q = {
    ...p,
    x: {
      ...p.x,
      attempts: p.x.attempts.map((a, i) => (i === 0 ? { ...a, witness: '0000000' } : a)),
    },
  };
  assert.equal(verifyCssDistanceProofSearch(r, q).status, 'proof-mismatch');
  assert.equal(
    verifyCssDistanceProofSearch({ ...r, maximumRoundsPerSector: 1 }, p).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyCssDistanceProofSearch({ ...r, maximumNodesPerSector: 1 }, p).status,
    'proof-mismatch',
  );
});

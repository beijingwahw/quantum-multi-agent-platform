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
  maximumNodesPerSector: 1000,
  maximumRoundsPerSector: 8,
  enableParityRefinement: true,
};
test('optional two-sector adaptive parity skips verified excluded weight and binds independent original mode', () => {
  const p = searchCssDistanceProofBracket(r);
  assert.equal(p.certificate?.verified.status, 'verified-exact-css-distance');
  assert.equal(p.x.attempts.at(-1)?.cutoff, 1);
  assert.equal(p.z.attempts.at(-1)?.cutoff, 1);
  assert.equal(
    verifyCssDistanceProofSearch(r, p).status,
    'verified-css-adaptive-distance-proof-search',
  );
  assert.equal(
    verifyCssDistanceProofSearch({ ...r, enableParityRefinement: false }, p).status,
    'proof-mismatch',
  );
  assert.equal(
    searchCssDistanceProofBracket({ ...r, enableParityRefinement: false }).x.attempts.at(-1)
      ?.cutoff,
    2,
  );
});

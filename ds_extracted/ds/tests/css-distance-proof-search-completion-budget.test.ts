import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCssDistanceProofBracket } from '../src/research/css-distance-proof-search.js';
import { verifyCssDistanceProofSearch } from '../src/research/css-distance-proof-search-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  qubits: 7,
  xChecks: h,
  zChecks: h,
  initialWeightCutoff: 3,
  maximumNodesPerSector: 2,
  maximumRoundsPerSector: 2,
  maximumCompletionBits: 7,
  maximumCompletionStatesPerSector: 256,
};
test('adaptive CSS search charges each successive terminal census against cumulative per-sector state cap', () => {
  const p = searchCssDistanceProofBracket(r);
  assert.equal(p.status, 'css-adaptive-distance-proof-verified');
  if (!p.certificate) return;
  assert.equal(p.certificate.verified.lowerBound, 3);
  assert.equal(
    verifyCssDistanceProofSearch(r, p).status,
    'verified-css-adaptive-distance-proof-search',
  );
  assert.equal(
    p.x.attempts.reduce((s, a) => s + a.chargedCompletionStates, 0),
    256,
  );
  assert.equal(
    searchCssDistanceProofBracket({ ...r, maximumCompletionStatesPerSector: 255 }).status,
    'css-adaptive-distance-proof-withheld',
  );
  assert.equal(
    verifyCssDistanceProofSearch({ ...r, maximumCompletionStatesPerSector: 255 }, p).status,
    'proof-mismatch',
  );
});

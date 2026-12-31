import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCssDistanceProofBracket } from '../src/research/css-distance-proof-search.js';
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
test('witness-guided adaptive proof search tightens both sectors to exact Steane distance', () => {
  const p = searchCssDistanceProofBracket(r);
  assert.equal(p.status, 'css-adaptive-distance-proof-verified');
  if (!p.certificate) return;
  assert.equal(p.certificate.verified.status, 'verified-exact-css-distance');
  assert.equal(p.certificate.verified.lowerBound, 3);
  assert.equal(p.certificate.verified.upperBound, 3);
  assert.ok(p.x.attempts.some((x) => x.status === 'witness'));
  assert.equal(p.x.attempts.at(-1)?.cutoff, 2);
  assert.equal(
    searchCssDistanceProofBracket({ ...r, maximumRoundsPerSector: 1 }).status,
    'css-adaptive-distance-proof-withheld',
  );
  assert.equal(
    searchCssDistanceProofBracket({ ...r, maximumNodesPerSector: 0 }).status,
    'css-adaptive-distance-proof-withheld',
  );
  assert.equal(
    searchCssDistanceProofBracket({ ...r, initialWeightCutoff: 1 }).certificate?.verified.status,
    'verified-css-distance-bracket',
  );
});

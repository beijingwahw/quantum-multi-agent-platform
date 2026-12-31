import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssMaximalCleaningRegionSearch } from '../src/research/css-maximal-cleaning-region-search.js';
import { verifyCssMaximalCleaningRegionSearch } from '../src/research/css-maximal-cleaning-region-search-replay.js';
const checks = ['1111000', '1100110', '1010101'],
  edges = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
test('independent logical-support upward closure verifies complete maximal antichain and detects omission', () => {
  const r = {
      qubits: 7,
      xChecks: checks,
      zChecks: checks,
      edges,
      spread: 0,
      maxLevel: 3,
      maxTransitions: 1000,
      maximumRegionMasks: 128,
      maximumExhaustiveOperations: 100000,
    },
    p = certifyCssMaximalCleaningRegionSearch(r);
  assert.equal(
    verifyCssMaximalCleaningRegionSearch(r, p).certificate
      ?.minimumSufficientLevelWithinCompleteRegionFamily,
    2,
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyCssMaximalCleaningRegionSearch(r, {
      ...p,
      certificate: { ...p.certificate, maximalRegions: p.certificate.maximalRegions.slice(1) },
    }).status,
    'proof-mismatch',
  );
});

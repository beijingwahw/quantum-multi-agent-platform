import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssMaximalCleaningRegionSearch } from '../src/research/css-maximal-cleaning-region-search.js';
const checks = ['1111000', '1100110', '1010101'],
  edges = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
test('complete finite Steane region antichain yields level two; incomplete mask census explicitly withholds', () => {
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
  assert.equal(p.certificate?.completeRegionMaskCount, 128);
  assert.equal(p.certificate?.minimumSufficientLevelWithinCompleteRegionFamily, 2);
  assert.equal(
    certifyCssMaximalCleaningRegionSearch({ ...r, maximumRegionMasks: 127 }).status,
    'CSS-maximal-region-mask-cap-withheld',
  );
});

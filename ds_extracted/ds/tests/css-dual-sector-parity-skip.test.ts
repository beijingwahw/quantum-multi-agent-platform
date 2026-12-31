import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveCssSectorWeightParity } from '../src/research/css-sector-parity-distance-proof.js';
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
test('verified odd quotient parity skips unnecessary weight-two lower search in exact dual Steane certificate', () => {
  assert.equal(
    deriveCssSectorWeightParity({ qubits: 7, checks: h, stabilizers: h, weightCutoff: 0 })
      .parityClass,
    'all-nontrivial-logicals-odd',
  );
  const p = searchCssDualSectorDistanceProof(r);
  assert.equal(p.certificate?.verified.status, 'verified-exact-css-dual-sector-distance');
  assert.equal(p.attempts.at(-1)?.cutoff, 1);
  assert.equal(
    verifyCssDualSectorDistanceSearch(r, p).status,
    'verified-css-dual-sector-distance-search-replay',
  );
});

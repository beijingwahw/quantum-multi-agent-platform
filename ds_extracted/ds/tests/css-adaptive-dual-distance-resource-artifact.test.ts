import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssAdaptiveDualDistanceResourceArtifact } from '../src/core/qpu/css-adaptive-dual-distance-resource-artifact.js';
import { verifyCssAdaptiveDualDistanceResourceArtifact } from '../src/core/qpu/css-adaptive-dual-distance-resource-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  search: {
    qubits: 7,
    xChecks: h,
    zChecks: h,
    xzDualityPermutation: [0, 1, 2, 3, 4, 5, 6],
    provedSector: 'X' as const,
    initialWeightCutoff: 7,
    maximumNodes: 1000,
    maximumRounds: 8,
  },
  minimumCorrectableWeight: 1,
  requireExactDistance: true,
};
test('adaptive dual-sector resource artifact proves full exact distance with parity-aware one-sector search', () => {
  const p = compileCssAdaptiveDualDistanceResourceArtifact(r);
  assert.equal(p.status, 'verified-css-adaptive-dual-distance-resource-artifact');
  assert.equal(
    verifyCssAdaptiveDualDistanceResourceArtifact(r, p).status,
    'verified-css-adaptive-dual-distance-resource-artifact-replay',
  );
  assert.equal(p.search.attempts.at(-1)?.cutoff, 1);
  assert.equal(
    compileCssAdaptiveDualDistanceResourceArtifact({ ...r, minimumCorrectableWeight: 2 }).status,
    'css-adaptive-dual-distance-requirement-unproved',
  );
  assert.equal(
    verifyCssAdaptiveDualDistanceResourceArtifact({ ...r, minimumCorrectableWeight: 2 }, p).status,
    'proof-mismatch',
  );
});

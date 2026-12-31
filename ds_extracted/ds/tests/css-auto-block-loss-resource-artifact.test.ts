import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssAutoBlockLossResourceArtifact } from '../src/core/qpu/css-auto-block-loss-resource-artifact.js';
import { verifyCssAutoBlockLossResourceArtifact } from '../src/core/qpu/css-auto-block-loss-resource-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '0000000'), ...h.map((x) => '0000000' + x)];
// Add a redundant row combining generators of both code blocks. Canonical
// RREF must recover the true decomposition even though raw support crosses.
const combined = Array.from(checks[0]!, (b, i) => (b === checks[3]![i] ? '0' : '1')).join('');
const geometry = {
  qubits: 14,
  xChecks: [...checks, combined],
  zChecks: checks,
  locatedErasures: [],
  maximumUnknownErrors: 1,
  maximumRegions: 42,
  maximumRankWork: 100000,
};
const r = { geometry, maximumDecompositionWork: 100000 };
test('automatic canonical components recover exact direct sum despite redundant cross-block generator', () => {
  const p = compileCssAutoBlockLossResourceArtifact(r);
  assert.equal(p.status, 'verified-css-auto-block-loss-resource-artifact');
  assert.equal(
    verifyCssAutoBlockLossResourceArtifact(r, p).status,
    'verified-css-auto-block-loss-resource-artifact-replay',
  );
  assert.deepEqual(
    p.artifact?.blocks.map((x) => x.qubits),
    [
      [0, 1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12, 13],
    ],
  );
  assert.equal(p.artifact?.regionsCharged, 42);
  assert.equal(
    compileCssAutoBlockLossResourceArtifact({ ...r, maximumDecompositionWork: 1 }).status,
    'css-auto-block-loss-resource-withheld',
  );
});

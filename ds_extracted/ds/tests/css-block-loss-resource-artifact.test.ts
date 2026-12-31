import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssBlockLossResourceArtifact } from '../src/core/qpu/css-block-loss-resource-artifact.js';
import { verifyCssBlockLossResourceArtifact } from '../src/core/qpu/css-block-loss-resource-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '0000000'), ...h.map((x) => '0000000' + x)];
const geometry = {
  qubits: 14,
  xChecks: checks,
  zChecks: checks,
  locatedErasures: [],
  maximumUnknownErrors: 1,
  maximumRegions: 42,
  maximumRankWork: 100000,
};
const r = {
  geometry,
  blocks: [
    { id: 'a', qubits: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'b', qubits: [7, 8, 9, 10, 11, 12, 13] },
  ],
  maximumDecompositionWork: 100000,
};
test('block factorization admission binds exact declared geometry and aggregate region resources', () => {
  const p = compileCssBlockLossResourceArtifact(r);
  assert.equal(p.status, 'verified-css-block-loss-resource-artifact');
  assert.equal(
    verifyCssBlockLossResourceArtifact(r, p).status,
    'verified-css-block-loss-resource-artifact-replay',
  );
  assert.equal(p.artifact?.regionsCharged, 42);
  assert.equal(
    compileCssBlockLossResourceArtifact({ ...r, geometry: { ...geometry, maximumRegions: 41 } })
      .status,
    'css-block-loss-resource-withheld',
  );
  assert.equal(
    verifyCssBlockLossResourceArtifact({ ...r, geometry: { ...geometry, locatedErasures: [0] } }, p)
      .status,
    'proof-mismatch',
  );
});

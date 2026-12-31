import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssLocatedErasureResourceArtifact } from '../src/core/qpu/css-located-erasure-resource-artifact.js';
import { verifyCssLocatedErasureResourceArtifact } from '../src/core/qpu/css-located-erasure-resource-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
const r = {
  qubits: 9,
  xChecks: checks,
  zChecks: checks,
  locatedErasures: [7, 8],
  maximumUnknownErrors: 1,
  maximumRegions: 100,
  maximumRankWork: 100000,
};
test('geometry-specific resource admission certifies known erasure of disjoint stabilizer ancillas', () => {
  const p = compileCssLocatedErasureResourceArtifact(r);
  assert.equal(p.status, 'verified-css-located-erasure-resource-artifact');
  assert.equal(
    verifyCssLocatedErasureResourceArtifact(r, p).status,
    'verified-css-located-erasure-resource-artifact-replay',
  );
  assert.equal(
    compileCssLocatedErasureResourceArtifact({ ...r, locatedErasures: [0, 1] }).status,
    'css-located-erasure-resource-withheld',
  );
  assert.equal(
    verifyCssLocatedErasureResourceArtifact({ ...r, locatedErasures: [0, 1] }, p).status,
    'proof-mismatch',
  );
  assert.equal(
    compileCssLocatedErasureResourceArtifact({ ...r, maximumRegions: 20 }).status,
    'css-located-erasure-resource-withheld',
  );
});

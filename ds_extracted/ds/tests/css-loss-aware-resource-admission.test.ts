import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssLossAwareResourceAdmission } from '../src/core/qpu/css-loss-aware-resource-admission.js';
import { verifyCssLossAwareResourceAdmission } from '../src/core/qpu/css-loss-aware-resource-admission-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
const geometry = {
  qubits: 9,
  xChecks: checks,
  zChecks: checks,
  locatedErasures: [7, 8],
  maximumUnknownErrors: 1,
  maximumRegions: 100,
  maximumRankWork: 100000,
};
const globalSearch = {
  qubits: 9,
  xChecks: checks,
  zChecks: checks,
  initialWeightCutoff: 6,
  maximumNodesPerSector: 10000,
  maximumRoundsPerSector: 8,
};
test('global distance sufficient gate falls back to exact known loss geometry without pretending general guarantee', () => {
  const r = { geometry, globalSearch },
    p = compileCssLossAwareResourceAdmission(r);
  assert.equal(p.artifact?.method, 'exact-fixed-erasure-region-census');
  assert.equal(
    verifyCssLossAwareResourceAdmission(r, p).status,
    'verified-css-loss-aware-resource-admission-replay',
  );
  const global = { ...r, geometry: { ...geometry, locatedErasures: [] } };
  const g = compileCssLossAwareResourceAdmission(global);
  assert.equal(g.artifact?.method, 'global-distance-sufficient-condition');
  assert.equal(
    verifyCssLossAwareResourceAdmission(global, g).status,
    'verified-css-loss-aware-resource-admission-replay',
  );
  assert.equal(
    compileCssLossAwareResourceAdmission({ ...r, geometry: { ...geometry, maximumRegions: 1 } })
      .status,
    'css-loss-aware-resource-withheld',
  );
  assert.equal(
    verifyCssLossAwareResourceAdmission(
      { ...r, geometry: { ...geometry, locatedErasures: [0, 1] } },
      p,
    ).status,
    'proof-mismatch',
  );
});

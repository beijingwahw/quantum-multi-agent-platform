import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssAutomaticDistanceResourceArtifact } from '../src/core/qpu/css-automatic-distance-resource-artifact.js';
import { verifyCssAutomaticDistanceResourceArtifact } from '../src/core/qpu/css-automatic-distance-resource-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  search: {
    qubits: 7,
    xChecks: h,
    zChecks: h,
    initialWeightCutoff: 7,
    maximumNodesPerSector: 10000,
    maximumRoundsPerSector: 8,
  },
  minimumCorrectableWeight: 1,
  requireExactDistance: true,
  maximumDualitySearchNodes: 100,
  maximumDualityRankWork: 100000,
};
test('automatic bounded duality positive witness reduces proof to one sector and fallback stays independently certified', () => {
  const p = compileCssAutomaticDistanceResourceArtifact(r);
  assert.equal(p.artifact?.method, 'verified-single-sector-duality');
  assert.equal(
    verifyCssAutomaticDistanceResourceArtifact(r, p).status,
    'verified-css-automatic-distance-resource-artifact-replay',
  );
  const fallback = { ...r, maximumDualitySearchNodes: 1 };
  const q = compileCssAutomaticDistanceResourceArtifact(fallback);
  assert.equal(q.artifact?.method, 'verified-two-sector-proof');
  assert.equal(
    verifyCssAutomaticDistanceResourceArtifact(fallback, q).status,
    'verified-css-automatic-distance-resource-artifact-replay',
  );
  assert.equal(verifyCssAutomaticDistanceResourceArtifact(fallback, p).status, 'proof-mismatch');
});

test('explicitly disabling parity refinement uses general two-sector proof rather than implicit dual parity', () => {
  const m = { ...r, search: { ...r.search, enableParityRefinement: false } };
  const p = compileCssAutomaticDistanceResourceArtifact(m);
  assert.equal(p.artifact?.method, 'verified-two-sector-proof');
  assert.equal(
    verifyCssAutomaticDistanceResourceArtifact(m, p).status,
    'verified-css-automatic-distance-resource-artifact-replay',
  );
});

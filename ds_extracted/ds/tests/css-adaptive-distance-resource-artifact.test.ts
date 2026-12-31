import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssAdaptiveDistanceResourceArtifact } from '../src/core/qpu/css-adaptive-distance-resource-artifact.js';
import { verifyCssAdaptiveDistanceResourceArtifact } from '../src/core/qpu/css-adaptive-distance-resource-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  search: {
    qubits: 7,
    xChecks: h,
    zChecks: h,
    initialWeightCutoff: 7,
    maximumNodesPerSector: 10000,
    maximumRoundsPerSector: 8,
    maximumDerivedCheckPairs: 8,
    maximumUniformPackingDenominator: 4,
  },
  minimumCorrectableWeight: 1,
  requireExactDistance: true,
};
test('adaptive resource admission discovers and proves exact distance and withholds on insufficient guarantee', () => {
  const p = compileCssAdaptiveDistanceResourceArtifact(r);
  assert.equal(p.status, 'verified-css-adaptive-distance-resource-artifact');
  assert.equal(p.artifact?.exactDistance, true);
  assert.equal(
    verifyCssAdaptiveDistanceResourceArtifact(r, p).status,
    'verified-css-adaptive-distance-resource-artifact-replay',
  );
  assert.equal(
    compileCssAdaptiveDistanceResourceArtifact({ ...r, minimumCorrectableWeight: 2 }).status,
    'css-adaptive-distance-requirement-unproved',
  );
  assert.equal(
    compileCssAdaptiveDistanceResourceArtifact({
      ...r,
      search: { ...r.search, initialWeightCutoff: 2 },
    }).status,
    'css-adaptive-distance-requirement-unproved',
  );
  const lower = {
    ...r,
    requireExactDistance: false,
    search: { ...r.search, initialWeightCutoff: 2 },
  };
  assert.equal(
    compileCssAdaptiveDistanceResourceArtifact(lower).status,
    'verified-css-adaptive-distance-resource-artifact',
  );
  assert.equal(
    verifyCssAdaptiveDistanceResourceArtifact({ ...r, minimumCorrectableWeight: 2 }, p).status,
    'proof-mismatch',
  );
});

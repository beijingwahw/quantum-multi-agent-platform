import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileBpxFinitePlanningArtifact } from '../src/core/qpu/bpx-finite-planning-artifact.js';
import { verifyBpxFinitePlanningArtifact } from '../src/core/qpu/bpx-finite-planning-artifact-replay.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('independent finite BPX artifact replay rejects fabricated normalized gap', () => {
  const r = {
    spectrum: {
      spatialDimension: 1,
      finestLevel: 2,
      maxFineNodes: 3,
      maxIntegerBits: 128,
      dyadicBits: 4,
      maxPsdChecks: 32,
    },
    maxFineEdges: 4,
    maxGradientEntryChecks: 16,
    dimensionlessRhs: [z(1), z(0), z(1)],
  };
  const p = compileBpxFinitePlanningArtifact(r),
    v = verifyBpxFinitePlanningArtifact(r, p);
  assert.equal(v.status, 'verified-finite-BPX-planning-artifact');
  const bad = structuredClone(p);
  bad.certificate!.normalizedGapProxies.gramInverseNormalizedEigenMinimumUpper.numerator = '1';
  assert.equal(verifyBpxFinitePlanningArtifact(r, bad).status, 'proof-mismatch');
});

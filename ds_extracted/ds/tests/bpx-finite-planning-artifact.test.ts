import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileBpxFinitePlanningArtifact } from '../src/core/qpu/bpx-finite-planning-artifact.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('core BPX planning binds condition, gradient, finite reference solution and normalized gap proxies', () => {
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
  const p = compileBpxFinitePlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-finite-BPX-planning-artifact');
  assert.deepEqual(
    p.certificate?.normalizedGapProxies.gradientInverseNormalizedSingularMinimumSquaredUpper,
    { numerator: '4', denominator: '1' },
  );
  assert.deepEqual(
    p.certificate?.normalizedGapProxies.gramInverseNormalizedEigenMinimumSquaredUpper,
    { numerator: '16', denominator: '1' },
  );
  assert.equal(p.certificate?.actualQueriesMeasured, false);
});

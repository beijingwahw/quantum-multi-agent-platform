import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareSubspaceAnalyticNumericalShots,
  type SubspaceAnalyticNumericalShotComparisonRequest,
} from '../src/research/subspace-analytic-numerical-shot-comparison.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceAnalyticNumericalShotComparisonRequest = {
  problem: {
    taskIds: ['x'],
    agentIds: ['a', 'b'],
    weights: [[1, 3]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  },
  buildOptions: { mixerHamiltonian: 'laplacian' },
  dimensionCap: 16,
  initialBasisIndex: 0,
  layerGroups: [[0]],
  maxWork: 100000,
  maxLeadingCoefficientBits: 128,
  maxAngleCertificateBits: 1024,
  maxProbabilityCertificateBits: 1024,
  minimumNormalizedReachableQuality: f(1, 1),
  angleStrategy: 'coefficient-aware',
  desiredAtLeastOneSuccess: f(1, 2),
  maximumNumericalShots: 1000,
  maxShotIntegerBits: 65536,
  maxShotWork: 100000,
};
test('same exact dyadic common angle separates rigorous sufficient shots from numerical distribution minimum', () => {
  const e = compareSubspaceAnalyticNumericalShots(r);
  assert.equal(e.status, 'compared');
  assert.ok(e.evidence);
  assert.deepEqual(e.evidence.dyadicAngle, f(1, 16));
  assert.deepEqual(e.evidence.analyticEventProbabilityLower, f(1, 1024));
  assert.equal(e.evidence.analyticSufficientShots, '1024');
  assert.equal(e.evidence.numericalObservationAtLeastAnalyticLower, true);
  assert.equal(e.evidence.numericalShotStatus, 'certified-minimum');
  assert.ok((e.evidence.numericalMinimum?.minimumShots ?? 1024) < 1024);
});

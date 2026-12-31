import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateSubspaceSmallAngleWitness } from '../src/research/subspace-small-angle-simulation-witness.js';
import type { SubspaceSmallAngleNoncancellationRequest } from '../src/research/subspace-small-angle-noncancellation.js';
const r: SubspaceSmallAngleNoncancellationRequest = {
  problem: {
    taskIds: ['x', 'y'],
    agentIds: ['a', 'b', 'c'],
    weights: [
      [1, 3, 0],
      [6, 0, 4],
    ],
    ineligible: [
      [false, false, true],
      [false, true, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  },
  buildOptions: { mixerHamiltonian: 'laplacian' },
  dimensionCap: 16,
  initialBasisIndex: 0,
  layerGroups: [[0, 1]],
  maxWork: 100000,
  maxLeadingCoefficientBits: 128,
  targetBasisIndex: 1,
  maxAngleCertificateBits: 1024,
  maxProbabilityCertificateBits: 1024,
};
test('exact representable dyadic small-angle witness has distinct rigorous lower bound and observed numerical Born probability', () => {
  const e = simulateSubspaceSmallAngleWitness(r);
  assert.equal(e.status, 'simulated-with-analytic-witness');
  assert.ok(e.evidence);
  assert.deepEqual(e.evidence.dyadicAngle, { numerator: '1', denominator: '512' });
  assert.equal(e.evidence.numericalObservationAtLeastAnalyticLower, true);
  assert.ok(e.evidence.observedTargetProbability > 0);
  assert.equal(e.evidence.numericalReplayIsNotAnalyticProof, true);
});

test('actual common-angle replay scales each physical fiber application by its exact positive integer multiplier', () => {
  const e = simulateSubspaceSmallAngleWitness({ ...r, groupAngleMultipliers: [[2, 3]] });
  assert.equal(e.status, 'simulated-with-analytic-witness');
  assert.deepEqual(e.evidence?.dyadicAngle, { numerator: '1', denominator: '8192' });
  assert.ok(e.evidence.observedTargetProbability > 0);
  assert.equal(e.evidence?.numericalObservationAtLeastAnalyticLower, true);
});

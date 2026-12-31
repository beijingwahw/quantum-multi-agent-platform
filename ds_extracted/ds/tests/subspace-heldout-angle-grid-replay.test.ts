import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifySubspaceHeldoutAngleGridReplay } from '../src/research/subspace-heldout-angle-grid-replay.js';
import {
  certifySubspaceHeldoutAngleGridConfidence,
  type SubspaceHeldoutAngleGridConfidenceRequest,
} from '../src/research/subspace-heldout-angle-grid-confidence.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceHeldoutAngleGridConfidenceRequest = {
  samplingModel: 'fixed-n-iid-numerical-born-weight-simulator',
  alphaBaselineLower: f(1, 80),
  alphaBaselineUpper: f(1, 80),
  alphaSelectedLower: f(1, 80),
  alphaSelectedUpper: f(1, 80),
  maximumFamilyAlpha: f(1, 20),
  gridBits: 12,
  maxIntegerBits: 4096,
  maxWork: 200000,
  heldout: {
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
    requiredGroups: [0, 1],
    layers: 1,
    maxWork: 100000,
    maxStates: 1000,
    maxTransitions: 1000,
    baselineLayerGroups: [[1, 0]],
    maxEvaluationsPerOrder: 2,
    candidates: [
      {
        id: 'zero',
        angles: [
          {
            gamma: 0.3,
            groupBetas: [
              { group: 0, beta: 0 },
              { group: 1, beta: 0 },
            ],
          },
        ],
      },
      {
        id: 'nonzero',
        angles: [
          {
            gamma: 0.3,
            groupBetas: [
              { group: 0, beta: 0.7 },
              { group: 1, beta: 0.7 },
            ],
          },
        ],
      },
    ],
    heldoutShotsPerOrder: 256,
    baselineHeldoutSeed: 42,
    selectedHeldoutSeed: 177,
    maxHeldoutRandomWords: 100000,
  },
};
const budget = {
  maxTrainingEvaluationsPerOrder: 2,
  maxStructuralWork: 100000,
  maxStructuralStates: 1000,
  maxStructuralTransitions: 1000,
  maxHeldoutRandomWords: 100000,
  maxConfidenceWork: 200000,
};
test('independent full numerical training and heldout confidence replay rejects altered counts and capacity', () => {
  const e = certifySubspaceHeldoutAngleGridConfidence(r);
  assert.ok(e.certificate);
  assert.equal(verifySubspaceHeldoutAngleGridReplay(r, e, budget).status, 'verified');
  const changed = { ...e, certificate: { ...e.certificate, heldoutRecordDigest: '0'.repeat(64) } };
  assert.equal(
    verifySubspaceHeldoutAngleGridReplay(r, changed, budget).status,
    'heldout-artifact-mismatch',
  );
  assert.equal(
    verifySubspaceHeldoutAngleGridReplay(r, e, { ...budget, maxTrainingEvaluationsPerOrder: 1 })
      .status,
    'replay-budget-insufficient',
  );
});

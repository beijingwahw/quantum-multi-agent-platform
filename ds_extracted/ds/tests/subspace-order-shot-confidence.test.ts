import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceOrderShotConfidence,
  type SubspaceOrderShotConfidenceRequest,
} from '../src/research/subspace-order-shot-confidence.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceOrderShotConfidenceRequest = {
  samplingModel: 'fixed-n-iid-numerical-born-weight-simulator',
  alphaBaselineLower: f(1, 80),
  alphaBaselineUpper: f(1, 80),
  alphaSelectedLower: f(1, 80),
  alphaSelectedUpper: f(1, 80),
  maximumFamilyAlpha: f(1, 20),
  gridBits: 12,
  maxIntegerBits: 4096,
  maxWork: 200000,
  ablation: {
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
    angles: [
      {
        gamma: 0.3,
        groupBetas: [
          { group: 0, beta: 0.7 },
          { group: 1, beta: 0.7 },
        ],
      },
    ],
    shotsPerOrder: 256,
    baselineSeed: 42,
    selectedSeed: 177,
    maxRandomWords: 100000,
  },
};
test('matched complete finite-shot rates yield exact signed simultaneous difference interval under declared model', () => {
  const e = certifySubspaceOrderShotConfidence(r);
  assert.equal(e.status, 'certified-conditional-simulation-confidence');
  assert.ok(e.certificate);
  assert.equal(e.certificate.baseline.optimalSuccesses, 0);
  assert.deepEqual(e.certificate.simultaneousConfidenceLower, f(19, 20));
  assert.equal(e.certificate.positiveDifferenceCorroborated, true);
  assert.ok(BigInt(e.certificate.differenceInterval.lower.numerator) > 0n);
  assert.equal(e.certificate.quantumAdvantageClaimAllowed, false);
  assert.equal(
    certifySubspaceOrderShotConfidence({ ...r, maxWork: 1 }).status,
    'confidence-budget-exhausted',
  );
  assert.throws(
    () => certifySubspaceOrderShotConfidence({ ...r, maximumFamilyAlpha: f(1, 80) }),
    /exceed/,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifySubspaceCoefficientAwareAngle } from '../src/research/subspace-coefficient-aware-angle.js';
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
test('exact coefficient-aware factorial tail bound sharpens the conservative common angle for every reached state', () => {
  const e = certifySubspaceCoefficientAwareAngle(r);
  assert.equal(e.status, 'certified-positive-probability-at-coefficient-aware-angle');
  assert.deepEqual(e.certificate?.commonPositiveAngleUpper, { numerator: '1', denominator: '64' });
  assert.equal(
    BigInt(e.certificate.targetProbabilityLowerAtAngleUpper.denominator),
    4n * 64n ** 4n,
  );
  const weighted = certifySubspaceCoefficientAwareAngle({ ...r, groupAngleMultipliers: [[2, 3]] });
  assert.equal(weighted.certificate?.commonPositiveAngleUpper.denominator, '167');
  assert.equal(
    certifySubspaceCoefficientAwareAngle({ ...r, maxAngleCertificateBits: 2 }).status,
    'angle-rational-budget-exhausted',
  );
});

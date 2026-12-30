import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceSmallAngleNoncancellation,
  type SubspaceSmallAngleNoncancellationRequest,
} from '../src/research/subspace-small-angle-noncancellation.js';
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
test('explicit rational uniform small angle provides positive rigorous target probability lower bound', () => {
  const e = certifySubspaceSmallAngleNoncancellation(r);
  assert.equal(e.status, 'certified-positive-probability-at-common-angle');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.commonPositiveAngleUpper, { numerator: '1', denominator: '384' });
  assert.equal(
    BigInt(e.certificate.targetProbabilityLowerAtAngleUpper.denominator),
    4n * 384n ** 4n,
  );
  assert.equal(e.certificate.targetProbabilityLowerAtAngleUpper.numerator, '1');
  assert.equal(
    certifySubspaceSmallAngleNoncancellation({ ...r, layerGroups: [[1, 0]] }).status,
    'target-not-structurally-reachable',
  );
  assert.equal(
    certifySubspaceSmallAngleNoncancellation({ ...r, maxAngleCertificateBits: 2 }).status,
    'angle-rational-budget-exhausted',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceSmallAngleObjectiveMass,
  type SubspaceSmallAngleObjectiveMassRequest,
} from '../src/research/subspace-small-angle-objective-mass.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceSmallAngleObjectiveMassRequest = {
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
  maxAngleCertificateBits: 1024,
  maxProbabilityCertificateBits: 1024,
  minimumNormalizedReachableQuality: f(1, 1),
};
test('common-angle analytical lower probability sums disjoint exact objective-threshold basis states', () => {
  const e = certifySubspaceSmallAngleObjectiveMass(r);
  assert.equal(e.status, 'certified-objective-event-lower-bound');
  assert.ok(e.certificate);
  assert.deepEqual(
    e.certificate.qualifying.map((x) => x.basisIndex),
    [1],
  );
  assert.equal(BigInt(e.certificate.objectiveEventProbabilityLower.denominator), 4n * 384n ** 4n);
  const half = certifySubspaceSmallAngleObjectiveMass({
    ...r,
    minimumNormalizedReachableQuality: f(1, 2),
  });
  assert.deepEqual(
    half.certificate?.qualifying.map((x) => x.basisIndex),
    [1, 2],
  );
  const zero = certifySubspaceSmallAngleObjectiveMass({ ...r, layerGroups: [[1, 0]] });
  assert.deepEqual(zero.certificate?.objectiveEventProbabilityLower, f(0, 1));
});

test('coefficient-aware common angle improves rigorous objective-event lower probability without changing structural target', () => {
  const e = certifySubspaceSmallAngleObjectiveMass({ ...r, angleStrategy: 'coefficient-aware' });
  assert.equal(e.status, 'certified-objective-event-lower-bound');
  assert.deepEqual(e.certificate?.commonAngle, { numerator: '1', denominator: '64' });
  assert.equal(BigInt(e.certificate.objectiveEventProbabilityLower.denominator), 4n * 64n ** 4n);
  assert.equal(e.certificate?.angleStrategy, 'coefficient-aware');
});

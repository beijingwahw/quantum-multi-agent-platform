import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceAnalyticShotBudget,
  type SubspaceAnalyticShotBudgetRequest,
} from '../src/research/subspace-analytic-shot-budget.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceAnalyticShotBudgetRequest = {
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
  desiredAtLeastOneSuccess: f(1, 2),
  maximumDeclaredShots: '1000000000000000000',
};
test('exact conservative analytic shot resource exposes tiny rigorous small-angle optimum probability', () => {
  const e = certifySubspaceAnalyticShotBudget(r);
  assert.equal(e.status, 'sufficient-declared-shot-cap');
  assert.ok(e.certificate);
  assert.equal(e.certificate.sufficientShots, (4n * 384n ** 4n).toString());
  assert.equal(e.certificate.minimumShotClaimAllowed, false);
  assert.equal(
    certifySubspaceAnalyticShotBudget({ ...r, maximumDeclaredShots: '1000' }).status,
    'shot-cap-not-certified-sufficient',
  );
  assert.equal(
    certifySubspaceAnalyticShotBudget({ ...r, layerGroups: [[1, 0]] }).certificate?.sufficientShots,
    null,
  );
});

test('sharper common-angle analytic event lower bound reduces conservative sufficient shot resource', () => {
  const e = certifySubspaceAnalyticShotBudget({ ...r, angleStrategy: 'coefficient-aware' });
  assert.equal(e.certificate?.sufficientShots, (4n * 64n ** 4n).toString());
  assert.equal(e.certificate?.minimumShotClaimAllowed, false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectSubspaceAnalyticOrder,
  type SubspaceAnalyticOrderSelectionRequest,
} from '../src/research/subspace-analytic-order-selection.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceAnalyticOrderSelectionRequest = {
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
  maxWork: 100000,
  maxLeadingCoefficientBits: 128,
  maxAngleCertificateBits: 1024,
  maxProbabilityCertificateBits: 1024,
  minimumNormalizedReachableQuality: f(1, 1),
  angleStrategy: 'coefficient-aware',
  candidates: [
    { id: 'reverse', layerGroups: [[1, 0]] },
    { id: 'forward', layerGroups: [[0, 1]] },
  ],
};
test('complete matched analytic order comparison selects a nonzero target guarantee over unreachable baseline', () => {
  const e = selectSubspaceAnalyticOrder(r);
  assert.equal(e.status, 'certified-finite-analytic-order-selection');
  assert.equal(e.certificate?.selected.id, 'forward');
  assert.deepEqual(e.certificate?.rows[0]?.objectiveEventProbabilityLower, f(0, 1));
  assert.equal(
    BigInt(e.certificate?.selected.report.objectiveEventProbabilityLower.denominator ?? '0'),
    4n * 64n ** 4n,
  );
  assert.throws(
    () =>
      selectSubspaceAnalyticOrder({
        ...r,
        candidates: [r.candidates[0]!, { id: 'bad', layerGroups: [[0, 0]] }],
      }),
    /Unmatched/,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectSubspaceAnalyticResource,
  type SubspaceAnalyticResourceSelectionRequest,
} from '../src/research/subspace-analytic-resource-selection.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SubspaceAnalyticResourceSelectionRequest = {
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
  desiredAtLeastOneSuccess: f(1, 2),
  maximumDeclaredShots: '100000000',
  allowedGroups: [0, 1],
  kernelCost: { fixedGroup: 1, perFiber: 0, perUpdatedState: 1 },
  maximumDeclaredKernelCost: 6,
  candidates: [
    { id: 'reverse', layerGroups: [[1, 0]] },
    { id: 'forward', layerGroups: [[0, 1]] },
  ],
};
test('finite declared kernel work and analytic sufficient-shot cap jointly admit only proof-bearing sequence', () => {
  const e = selectSubspaceAnalyticResource(r);
  assert.equal(e.status, 'certified-finite-resource-selection');
  assert.equal(e.certificate?.selected?.id, 'forward');
  assert.equal(e.certificate?.selected?.cost, 6);
  assert.equal(e.certificate?.selected?.sufficientShots, (4n * 64n ** 4n).toString());
  assert.equal(
    selectSubspaceAnalyticResource({ ...r, maximumDeclaredShots: '1000' }).status,
    'no-certifiably-sufficient-declared-order',
  );
  assert.equal(
    selectSubspaceAnalyticResource({ ...r, maximumDeclaredKernelCost: 3 }).certificate?.selected,
    null,
  );
});

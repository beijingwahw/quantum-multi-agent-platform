import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifySubspaceLeadingSupportOrder,
  type SubspaceLeadingSupportOrderRequest,
} from '../src/research/subspace-leading-support-order.js';
const r: SubspaceLeadingSupportOrderRequest = {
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
};
test('single-basis equal-sign ordered fiber paths give exact noncancelling leading common-angle Taylor orders', () => {
  const e = certifySubspaceLeadingSupportOrder(r);
  assert.equal(e.status, 'certified-leading-noncancellation');
  assert.deepEqual(e.certificate?.rows, [
    { basisIndex: 0, leadingOrder: 0, leadingCoefficientMagnitude: '1', phasePowerOfI: 0 },
    { basisIndex: 1, leadingOrder: 2, leadingCoefficientMagnitude: '1', phasePowerOfI: 2 },
    { basisIndex: 2, leadingOrder: 1, leadingCoefficientMagnitude: '1', phasePowerOfI: 1 },
  ]);
  assert.equal(e.certificate?.generatorNormSum, '4');
  const repeats = certifySubspaceLeadingSupportOrder({ ...r, layerGroups: [[0, 0]] });
  assert.equal(
    repeats.certificate?.rows.find((x) => x.basisIndex === 2)?.leadingCoefficientMagnitude,
    '2',
  );
  assert.equal(
    certifySubspaceLeadingSupportOrder({
      ...r,
      layerGroups: [[0, 0]],
      maxLeadingCoefficientBits: 1,
    }).status,
    'leading-coefficient-budget-exhausted',
  );
  const adjacency = certifySubspaceLeadingSupportOrder({
    ...r,
    buildOptions: { mixerHamiltonian: 'adjacency' },
  });
  assert.equal(adjacency.certificate?.rows.find((x) => x.basisIndex === 2)?.phasePowerOfI, 3);
});

test('positive integer per-application weights preserve leading noncancellation and weighted generator norm', () => {
  const e = certifySubspaceLeadingSupportOrder({ ...r, groupAngleMultipliers: [[2, 3]] });
  assert.equal(e.status, 'certified-leading-noncancellation');
  assert.equal(e.certificate?.generatorNormSum, '10');
  assert.equal(
    e.certificate?.rows.find((x) => x.basisIndex === 1)?.leadingCoefficientMagnitude,
    '6',
  );
  const repeated = certifySubspaceLeadingSupportOrder({
    ...r,
    layerGroups: [[0, 0]],
    groupAngleMultipliers: [[2, 3]],
  });
  assert.equal(
    repeated.certificate?.rows.find((x) => x.basisIndex === 2)?.leadingCoefficientMagnitude,
    '5',
  );
  assert.throws(
    () => certifySubspaceLeadingSupportOrder({ ...r, groupAngleMultipliers: [[1, 0]] }),
    /multipliers/,
  );
});

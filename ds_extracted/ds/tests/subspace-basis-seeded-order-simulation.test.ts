import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateSubspaceBasisSeededOrder,
  type SubspaceBasisSeededOrderSimulationRequest,
} from '../src/research/subspace-basis-seeded-order-simulation.js';
const r: SubspaceBasisSeededOrderSimulationRequest = {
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
  layers: [
    {
      gamma: 0.3,
      mixers: [
        { group: 1, beta: 0.37 },
        { group: 0, beta: 0.37 },
      ],
    },
  ],
  maxWork: 100000,
};
test('actual ideal seeded fiber circuit respects ordered structural support and exact optimum labels', () => {
  const e = simulateSubspaceBasisSeededOrder(r);
  assert.equal(e.status, 'simulated');
  assert.ok(e.evidence);
  assert.equal(e.evidence.outsideStructuralSupportMass, 0);
  assert.equal(e.evidence.globalOptimalMass, 0);
  const f = simulateSubspaceBasisSeededOrder({
    ...r,
    layers: [
      {
        gamma: 0.3,
        mixers: [
          { group: 0, beta: 0.37 },
          { group: 1, beta: 0.37 },
        ],
      },
    ],
  });
  assert.ok((f.evidence?.globalOptimalMass ?? 0) > 0);
  assert.equal(f.evidence?.outsideStructuralSupportMass, 0);
  assert.equal(e.evidence.quantumAdvantageClaimAllowed, false);
  assert.throws(
    () => simulateSubspaceBasisSeededOrder({ ...r, layers: [{ gamma: 100, mixers: [] }] }),
    /angles/,
  );
});

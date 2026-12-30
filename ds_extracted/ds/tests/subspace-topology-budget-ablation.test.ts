import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareSubspaceTopologyBudgetAblation,
  type SubspaceTopologyBudgetAblationRequest,
} from '../src/research/subspace-topology-budget-ablation.js';
const r: SubspaceTopologyBudgetAblationRequest = {
  problem: {
    taskIds: ['x', 'y'],
    agentIds: ['a', 'b', 'c'],
    weights: [
      [1, 10, 0],
      [10, 1, 0],
    ],
    ineligible: [
      [false, false, false],
      [false, false, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  },
  initialAssignment: [0, 1],
  baseline: { mixerTopology: 'legacy' },
  comparison: { mixerTopology: 'move-and-swap' },
  dimensionCap: 32,
  kernelCost: { fixedGroup: 1, perFiber: 0, perUpdatedState: 0 },
  maximumGroupApplications: 1,
  maximumDeclaredCost: 1,
  maxWork: 300000,
  maxStates: 1000,
  maxTransitions: 10000,
  maxDominanceComparisons: 1000,
  gamma: 0.3,
  beta: 0.7,
};
test('matched declared single group budget gives actual exchange-state inaccessible legacy and accessible enhanced topology', () => {
  const e = compareSubspaceTopologyBudgetAblation(r);
  assert.equal(e.status, 'simulated-matched-budget-comparison');
  assert.ok(e.evidence);
  assert.equal(e.evidence.baseline.simulation.globalOptimalMass, 0);
  assert.ok(e.evidence.comparison.simulation.globalOptimalMass > 0);
  assert.equal(e.evidence.quantumAdvantageClaimAllowed, false);
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDistributedFtNetwork,
  evaluateFaultTolerantEnvelope,
  evaluateFaultTolerantGate,
  evaluateFaultTolerantModelDisagreement,
} from '../src/core/ft-cost-gate.js';
const cost = {
  logicalQubits: 6,
  physicalQubits: 42,
  tGates: 9,
  physicalTwoQubitGates: 2132,
  qecCycles: 12,
  rusAttempts: 3,
  postselectionDiscardRate: 0.02,
  successProbability: 0.8,
};
const budget = {
  maxLogicalQubits: 8,
  maxPhysicalQubits: 100,
  maxTGates: 20,
  maxPhysicalTwoQubitGates: 3000,
  maxQecCycles: 20,
  maxRusAttempts: 5,
  maxPostselectionDiscardRate: 0.1,
  minSuccessProbability: 0.7,
  minApproximationRatio: 0.75,
};
describe('fault-tolerant promotion gate', () => {
  it('promotes only when quality and all costs fit', () =>
    assert.equal(evaluateFaultTolerantGate(cost, budget, 0.8).eligible, true));
  it('reports every exceeded gate', () => {
    const result = evaluateFaultTolerantGate(
      { ...cost, physicalQubits: 101, tGates: 21, successProbability: 0.4 },
      budget,
      0.5,
    );
    assert.deepEqual(result.reasons, [
      'physical-qubits',
      'T-gates',
      'success-probability',
      'approximation-ratio',
    ]);
  });
  it('rejects malformed budgets instead of allowing a gate bypass', () => {
    assert.throws(
      () => evaluateFaultTolerantGate(cost, { ...budget, maxTGates: -1 }, 0.8),
      /Invalid fault-tolerant resource: tGates/,
    );
    assert.throws(
      () => evaluateFaultTolerantGate(cost, { ...budget, minApproximationRatio: 1.1 }, 0.8),
      /Invalid fault-tolerant probability: minApproximationRatio/,
    );
    assert.throws(
      () => evaluateFaultTolerantGate(cost, { ...budget, minSuccessProbability: NaN }, 0.8),
      /Invalid fault-tolerant probability: minSuccessProbability/,
    );
  });

  it('requires the conservative resource endpoint to fit the budget', () => {
    const decision = evaluateFaultTolerantEnvelope(
      {
        nominalCost: cost,
        upperCost: { ...cost, physicalQubits: 90, qecCycles: 18, successProbability: 0.74 },
        confidenceLevel: 0.9,
      },
      budget,
      0.8,
    );
    assert.equal(decision.nominalEligible, true);
    assert.equal(decision.eligible, true);
    assert.equal(decision.confidenceLevel, 0.9);
  });

  it('rejects an interval whose endpoint moves in the optimistic direction', () => {
    assert.throws(
      () =>
        evaluateFaultTolerantEnvelope(
          {
            nominalCost: cost,
            upperCost: { ...cost, physicalQubits: 41 },
            confidenceLevel: 0.9,
          },
          budget,
          0.8,
        ),
      /upper bound is below nominal: physicalQubits/,
    );
  });

  it('keeps nominal success separate when the interval fails promotion', () => {
    const decision = evaluateFaultTolerantEnvelope(
      {
        nominalCost: cost,
        upperCost: { ...cost, physicalQubits: 101, successProbability: 0.72 },
        confidenceLevel: 0.9,
      },
      budget,
      0.8,
    );
    assert.equal(decision.nominalEligible, true);
    assert.equal(decision.eligible, false);
    assert.deepEqual(decision.reasons, ['physical-qubits']);
  });
});

describe('distributed FT network gate', () => {
  it('accounts for Bell-pair capacity and declared fidelity floor', () => {
    const decision = evaluateDistributedFtNetwork({
      remoteLogicalTwoQubitGates: 70,
      executionCycles: 2,
      bellPairsPerCycle: 40,
      bellPairFidelity: 0.985,
      minBellPairFidelity: 0.981,
    });
    assert.equal(decision.eligible, true);
    assert.equal(decision.requiredBellPairs, 70);
    assert.equal(decision.availableBellPairs, 80);
    assert.equal(decision.capacityUtilization, 0.875);
  });

  it('reports capacity and fidelity failures independently', () => {
    const decision = evaluateDistributedFtNetwork({
      remoteLogicalTwoQubitGates: 81,
      executionCycles: 2,
      bellPairsPerCycle: 40,
      bellPairFidelity: 0.97,
      minBellPairFidelity: 0.981,
    });
    assert.equal(decision.eligible, false);
    assert.deepEqual(decision.reasons, ['bell-pair-capacity', 'bell-pair-fidelity']);
  });

  it('rejects non-discrete network resources and invalid fidelity', () => {
    assert.throws(
      () =>
        evaluateDistributedFtNetwork({
          remoteLogicalTwoQubitGates: 1.5,
          executionCycles: 2,
          bellPairsPerCycle: 40,
          bellPairFidelity: 0.99,
          minBellPairFidelity: 0.98,
        }),
      /Invalid distributed FT resource: remoteLogicalTwoQubitGates/,
    );
    assert.throws(
      () =>
        evaluateDistributedFtNetwork({
          remoteLogicalTwoQubitGates: 1,
          executionCycles: 2,
          bellPairsPerCycle: 40,
          bellPairFidelity: 1.01,
          minBellPairFidelity: 0.98,
        }),
      /Invalid distributed FT probability: bellPairFidelity/,
    );
  });
});

describe('FT model disagreement gate', () => {
  it('reports structural spread across independent resource models', () => {
    const decision = evaluateFaultTolerantModelDisagreement(
      [
        { modelId: 'surface-code-a', cost },
        { modelId: 'surface-code-b', cost: { ...cost, physicalQubits: 84, qecCycles: 24 } },
      ],
      2,
    );
    assert.equal(decision.eligible, true);
    assert.equal(decision.maxCountRatio, 2);
    assert.deepEqual(decision.modelIds, ['surface-code-a', 'surface-code-b']);
  });

  it('blocks promotion when model disagreement exceeds the declared ratio', () => {
    const decision = evaluateFaultTolerantModelDisagreement(
      [
        { modelId: 'a', cost },
        { modelId: 'b', cost: { ...cost, physicalQubits: 101 } },
      ],
      1.5,
    );
    assert.equal(decision.eligible, false);
    assert.deepEqual(decision.reasons, ['model-disagreement']);
  });

  it('rejects insufficient or duplicate model evidence', () => {
    assert.throws(() => evaluateFaultTolerantModelDisagreement([{ modelId: 'a', cost }], 2), /two/);
    assert.throws(
      () =>
        evaluateFaultTolerantModelDisagreement(
          [
            { modelId: 'a', cost },
            { modelId: 'a', cost },
          ],
          2,
        ),
      /IDs must be nonempty and unique/,
    );
  });
});

it('keeps Bell-pair capacity evidence exact and uses a JSON-safe undefined utilization', () => {
  const profile = {
    remoteLogicalTwoQubitGates: 1,
    executionCycles: 1,
    bellPairsPerCycle: 0,
    bellPairFidelity: 0.99,
    minBellPairFidelity: 0.98,
  };
  const blocked = evaluateDistributedFtNetwork(profile);
  assert.equal(blocked.eligible, false);
  assert.equal(blocked.capacityUtilization, null);
  assert.deepEqual(JSON.parse(JSON.stringify(blocked)), blocked);
  assert.equal(
    evaluateDistributedFtNetwork({ ...profile, remoteLogicalTwoQubitGates: 0 }).capacityUtilization,
    0,
  );
  assert.equal(
    evaluateDistributedFtNetwork({
      ...profile,
      executionCycles: Number.MAX_SAFE_INTEGER,
      bellPairsPerCycle: 1,
    }).availableBellPairs,
    Number.MAX_SAFE_INTEGER,
  );
  assert.throws(
    () =>
      evaluateDistributedFtNetwork({
        ...profile,
        executionCycles: Number.MAX_SAFE_INTEGER,
        bellPairsPerCycle: 2,
      }),
    /Bell-pair capacity exceeds/,
  );
});

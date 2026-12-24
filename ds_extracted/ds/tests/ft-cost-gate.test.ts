import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFaultTolerantGate } from '../src/core/ft-cost-gate.js';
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
});

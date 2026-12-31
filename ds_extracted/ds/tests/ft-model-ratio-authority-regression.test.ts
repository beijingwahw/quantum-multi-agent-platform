import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFaultTolerantModelDisagreement as compare,
  evaluateFaultTolerantEnvelope,
  type FaultTolerantCostProfile,
  type FaultTolerantBudget,
} from '../src/core/ft-cost-gate.js';
const cost: FaultTolerantCostProfile = {
  logicalQubits: 2,
  physicalQubits: 8,
  tGates: 3,
  physicalTwoQubitGates: 12,
  qecCycles: 3,
  rusAttempts: 1,
  postselectionDiscardRate: 0,
  successProbability: 1,
};
const budget: FaultTolerantBudget = {
  maxLogicalQubits: 2,
  maxPhysicalQubits: 8,
  maxTGates: 4,
  maxPhysicalTwoQubitGates: 12,
  maxQecCycles: 4,
  maxRusAttempts: 1,
  maxPostselectionDiscardRate: 0,
  minSuccessProbability: 1,
  minApproximationRatio: 1,
};
test('exact count ratio rejects a rounded-down budget boundary', () => {
  const r = compare(
    [
      { modelId: 'a', cost },
      { modelId: 'b', cost: { ...cost, tGates: 4 } },
    ],
    4 / 3,
  );
  assert.equal(r.eligible, false);
  assert.equal(r.maxCountRatio, 4 / 3);
  assert.deepEqual(r.maxCountRatioExact, { numerator: '4', denominator: '3' });
  assert.equal(
    compare(
      [
        { modelId: 'a', cost },
        { modelId: 'b', cost: { ...cost, tGates: 4 } },
      ],
      1.3333333333333335,
    ).eligible,
    true,
  );
});
test('positive over zero is explicitly unbounded and JSON stable', () => {
  const r = compare(
    [
      { modelId: 'a', cost: { ...cost, tGates: 0 } },
      { modelId: 'b', cost },
    ],
    Number.MAX_VALUE,
  );
  assert.equal(r.eligible, false);
  assert.equal(r.maxCountRatio, null);
  assert.equal(r.maxCountRatioExact, null);
  assert.deepEqual(r.unboundedCountKeys, ['tGates']);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
  assert.throws(
    () =>
      compare(
        [
          { modelId: ' ', cost },
          { modelId: 'b', cost },
        ],
        2,
      ),
    /IDs/,
  );
});
test('returned conservative profile is bound to the validated envelope snapshot', () => {
  const upper = { ...cost, tGates: 4 };
  const r = evaluateFaultTolerantEnvelope(
    { nominalCost: cost, upperCost: upper, confidenceLevel: 0.95 },
    budget,
    1,
  );
  assert.equal(r.eligible, true);
  upper.tGates = 1000;
  assert.equal(r.conservativeCost.tGates, 4);
});

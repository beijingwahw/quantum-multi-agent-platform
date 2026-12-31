import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectFixedIntervalGuardedRobustOrderMenu } from '../src/research/fixed-interval-guarded-robust-order-menu.js';
const schedule = {
  resources: ['a'],
  tasks: [
    { id: 'a', start: 0, end: 2, eligible: [{ resource: 'a', value: 1 }] },
    { id: 'b', start: 1, end: 3, eligible: [{ resource: 'a', value: 2 }] },
  ],
  order: [0, 1],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
  maxCleanAncillas: 0,
  maxGateReplayWork: 1000,
  maxCliffordTGates: 1000,
  maxScheduledGates: 1000,
  maxTimelineTicks: 10000,
  durations: { h: 1, x: 1, s: 1, sdg: 1, cx: 2, t: 3, tdg: 3 },
};
const supply = {
  firstAttemptTick: 0,
  periodTicks: 1,
  acceptanceNumerator: 1,
  acceptanceDenominator: 1,
  bufferCapacity: 10,
  initialStored: 0,
  maxIntegerBits: 1024,
  maxDpStates: 10000,
  maxTransitions: 100000,
  maxFactories: 2,
  physicalQubitsPerFactory: 100,
};
const factory = {
  schedule,
  maxScheduleReplayGates: 1000,
  tSupply: supply,
  tdgSupply: supply,
  maximumJointFailure: { numerator: '0', denominator: '1' },
  maxFactoryPhysicalQubits: 1000,
  maxCohortEvaluations: 4,
  maxPairWork: 4,
  maxJointIntegerBits: 2048,
};
const preparation = {
  ideal: { ...schedule, maxStateWork: 10000, maxStates: 100, maxTransitions: 100 },
  factory,
  consumedTFailureUpper: { numerator: '1', denominator: '100' },
  consumedTdgFailureUpper: { numerator: '1', denominator: '100' },
  otherCircuitFailureUpper: { numerator: '1', denominator: '100' },
  shotPolicy: {
    desiredAtLeastOneSuccess: { numerator: '19', denominator: '20' },
    maximumShots: 100,
    maxIntegerBits: 1024,
    maxWork: 10000,
  },
  maxErrorIntegerBits: 2048,
  independentPreparations: true,
};
test('complete matched robust order menu selects the higher conditional lower bound with same model and declared policies', () => {
  const r = {
    preparation,
    orders: [
      [0, 1],
      [1, 0],
    ],
    maxOrderEvaluations: 2,
    maxTotalDeclaredCohortEvaluations: 8,
  };
  const p = selectFixedIntervalGuardedRobustOrderMenu(r);
  assert.equal(p.status, 'selected-complete-menu');
  assert.deepEqual(p.certificate?.selectedOrder, [1, 0]);
  assert.deepEqual(p.certificate?.selectedOptimalProbabilityLower, {
    numerator: '9',
    denominator: '20',
  });
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.sufficientPreparationCount),
    [14, 6],
  );
  assert.notEqual(p.certificate?.rows[0]?.programDigest, p.certificate?.rows[1]?.programDigest);
  assert.equal(
    selectFixedIntervalGuardedRobustOrderMenu({ ...r, maxTotalDeclaredCohortEvaluations: 7 })
      .status,
    'menu-work-budget-exhausted',
  );
  assert.throws(
    () =>
      selectFixedIntervalGuardedRobustOrderMenu({
        ...r,
        orders: [
          [0, 1],
          [0, 1],
        ],
      }),
    /duplicate/,
  );
});

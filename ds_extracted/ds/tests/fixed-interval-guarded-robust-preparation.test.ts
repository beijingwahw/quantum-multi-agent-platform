import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFixedIntervalGuardedRobustPreparation } from '../src/research/fixed-interval-guarded-robust-preparation.js';
const schedule = {
  resources: ['a'],
  tasks: [
    { id: 'a', start: 0, end: 2, eligible: [{ resource: 'a', value: 1 }] },
    { id: 'b', start: 1, end: 3, eligible: [{ resource: 'a', value: 2 }] },
  ],
  order: [1, 0],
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
const r = {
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
test('compiled typed magic fault union lowers exact ideal optimal rate and conservatively increases sufficient preparation count', () => {
  const p = certifyFixedIntervalGuardedRobustPreparation(r);
  assert.equal(p.status, 'conditional-bound-certified');
  assert.deepEqual(p.certificate?.idealOptimalProbability, { numerator: '1', denominator: '2' });
  assert.deepEqual(p.certificate?.totalFaultUnionUpper, { numerator: '1', denominator: '20' });
  assert.deepEqual(p.certificate?.optimalProbabilityLower, { numerator: '9', denominator: '20' });
  assert.equal(p.certificate?.sufficientPreparationCount, 6);
  const dependent = certifyFixedIntervalGuardedRobustPreparation({
    ...r,
    independentPreparations: false,
  });
  assert.equal(dependent.status, 'conditional-single-preparation-bound-only');
  assert.equal(dependent.certificate?.sufficientPreparationCount, null);
  assert.throws(
    () =>
      certifyFixedIntervalGuardedRobustPreparation({ ...r, ideal: { ...r.ideal, order: [0, 1] } }),
    /identity/,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectFixedIntervalGuardedStochasticMagicCohort } from '../src/research/fixed-interval-guarded-stochastic-magic-cohort.js';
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
  periodTicks: 2,
  acceptanceNumerator: 1,
  acceptanceDenominator: 1,
  bufferCapacity: 10,
  initialStored: 0,
  maxIntegerBits: 1024,
  maxDpStates: 10000,
  maxTransitions: 100000,
  maxFactories: 3,
  physicalQubitsPerFactory: 100,
};
const r = {
  schedule,
  maxScheduleReplayGates: 1000,
  tSupply: supply,
  tdgSupply: supply,
  maximumJointFailure: { numerator: '1', denominator: '20' },
  maxFactoryPhysicalQubits: 1000,
  maxCohortEvaluations: 6,
  maxPairWork: 9,
  maxJointIntegerBits: 2048,
};
test('complete typed cohort census proves minimum declared union-bound footprint and rejects late supply', () => {
  const p = selectFixedIntervalGuardedStochasticMagicCohort(r);
  assert.equal(p.status, 'certified-minimum-footprint');
  assert.equal(p.certificate?.selected?.totalFactoryPhysicalQubits, '200');
  assert.deepEqual(p.certificate?.selected?.jointFailureUpper, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(p.certificate?.pairs, 9);
  assert.equal(
    selectFixedIntervalGuardedStochasticMagicCohort({
      ...r,
      tdgSupply: { ...supply, firstAttemptTick: 100 },
    }).status,
    'no-cohort-under-declared-union-bound',
  );
  assert.equal(
    selectFixedIntervalGuardedStochasticMagicCohort({ ...r, maxPairWork: 8 }).status,
    'cohort-census-budget-exhausted',
  );
});
test('nontrivial exact stochastic pool probabilities yield a capped cross-pool miss union bound', () => {
  const p = selectFixedIntervalGuardedStochasticMagicCohort({
    ...r,
    tSupply: { ...supply, acceptanceDenominator: 2 },
    tdgSupply: { ...supply, acceptanceDenominator: 2 },
    maximumJointFailure: { numerator: '1', denominator: '2' },
  });
  assert.equal(p.status, 'certified-minimum-footprint');
  const f = p.certificate.selected.jointFailureUpper;
  assert.ok(2n * BigInt(f.numerator) <= BigInt(f.denominator));
});

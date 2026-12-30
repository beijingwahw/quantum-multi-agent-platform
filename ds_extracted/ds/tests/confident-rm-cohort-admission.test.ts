import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyConfidentRmCohortAdmission,
  type ConfidentRmCohortAdmissionRequest,
} from '../src/research/confident-rm-cohort-admission.js';
const profile = {
  attempts: 100,
  passed: 100,
  alpha: { numerator: 1, denominator: 40 },
  precisionBits: 24,
  maxIntegerBits: 4096,
  maxWork: 10000,
  assumptions: {
    attemptCountFixed: true,
    allAttemptsRecorded: true,
    independentStationaryBlocks: true,
    idealIndependentInputPhaseErrors: true,
  },
};
const r: ConfidentRmCohortAdmissionRequest = {
  contextId: 'confidence-rm-cohort',
  factoryCalibration: [profile, profile],
  firstAttemptTick: 0,
  periodTicks: 1,
  bufferCapacity: 0,
  initialStored: 0,
  demands: [{ id: 'both', releaseTick: 0, deadlineTick: 0, states: 2 }],
  minimumSuccessNumerator: 9,
  minimumSuccessDenominator: 10,
  maxIntegerBits: 4096,
  maxDpStates: 100,
  maxTransitions: 1000,
  maximumFamilyConfidenceFailure: { numerator: 1, denominator: 20 },
  minimumJointSuccess: { numerator: 9, denominator: 10 },
  maxTotalConfidenceWork: 20000,
  futureAttemptsMatchCalibrationDeclared: true,
  independentFutureAttemptsDeclared: true,
};
test('simultaneous RM acceptance confidence propagates to separate future deadline-quality bound', () => {
  const e = certifyConfidentRmCohortAdmission(r);
  assert.equal(e.status, 'declared-confidence-cohort-admitted');
  const c = e.certificate;
  assert.ok(c);
  assert.deepEqual(c.simultaneousConfidenceLower, { numerator: '19', denominator: '20' });
  const p = c.conditionalFutureDeadlinesAndNoConsumedErrorLower;
  assert.ok(BigInt(p.numerator) * 10n > 9n * BigInt(p.denominator));
  assert.equal(c.consumedStates, 2);
  assert.throws(
    () =>
      certifyConfidentRmCohortAdmission({
        ...r,
        maximumFamilyConfidenceFailure: { numerator: 1, denominator: 25 },
      }),
    /failure allocations/,
  );
  const withheld = certifyConfidentRmCohortAdmission({
    ...r,
    factoryCalibration: [
      profile,
      { ...profile, assumptions: { ...profile.assumptions, allAttemptsRecorded: false } },
    ],
  });
  assert.equal(withheld.status, 'factory-confidence-withheld');
  assert.equal(
    certifyConfidentRmCohortAdmission({ ...r, futureAttemptsMatchCalibrationDeclared: false })
      .status,
    'future-model-assumptions-withheld',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyMagicRmConfidenceAdmission,
  type CertifiedMagicRmConfidenceAdmissionRequest,
} from '../src/research/certified-magic-rm-confidence-admission.js';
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
const r: CertifiedMagicRmConfidenceAdmissionRequest = {
  lowering: {
    logicalQubits: 2,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
    ],
    supply: {
      contextId: 'magic-rm-confidence',
      factories: 2,
      factoryPeriodCycles: 3,
      measurementCycles: 1,
      maxExactTransitions: 100,
    },
    maxRationalBits: 256,
    maxWorkPerCheck: 10000,
    maxTotalWork: 1000000,
  },
  cohort: {
    factoryCalibration: [profile, profile],
    firstAttemptTick: 0,
    bufferCapacity: 0,
    initialStored: 0,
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
  },
  maxTotalWork: 2000000,
};
test('verified symbolic batch deadlines consume two declared simultaneous RM confidence certificates without conflating probabilities', () => {
  const e = certifyMagicRmConfidenceAdmission(r);
  assert.equal(e.status, 'declared-symbolic-rm-confidence-admitted');
  if (e.status !== 'declared-symbolic-rm-confidence-admitted')
    throw new Error('Expected admitted fixture');
  assert.deepEqual(e.simultaneousConfidenceLower, { numerator: '19', denominator: '20' });
  assert.deepEqual(e.boundMagicDemandIds, ['a', 'b']);
  assert.equal(e.cohort.certificate?.consumedStates, 2);
  assert.equal(
    certifyMagicRmConfidenceAdmission({
      ...r,
      cohort: { ...r.cohort, futureAttemptsMatchCalibrationDeclared: false },
    }).status,
    'cohort-confidence-withheld',
  );
  assert.equal(
    certifyMagicRmConfidenceAdmission({ ...r, maxTotalWork: 1 }).status,
    'work-budget-exhausted',
  );
});

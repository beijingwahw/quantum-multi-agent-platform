import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyMagicRmExactAdmission,
  type CertifiedMagicRmExactAdmissionRequest,
} from '../src/research/certified-magic-rm-exact-admission.js';
import { certifyMagicRmAdmission } from '../src/research/certified-magic-rm-admission.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const r: CertifiedMagicRmExactAdmissionRequest = {
  lowering: {
    logicalQubits: 2,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
    ],
    supply: {
      contextId: 'magic-rm-exact',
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
    factoryInputProfiles: [
      Array.from({ length: 15 }, () => f(0, 1)),
      Array.from({ length: 15 }, (_, i) => (i < 3 ? f(1, 10) : f(0, 1))),
    ],
    firstAttemptTick: 0,
    bufferCapacity: 2,
    initialStored: 0,
    minimumSuccessNumerator: 7,
    minimumSuccessDenominator: 10,
    maxIntegerBits: 256,
    maxDpStates: 100,
    maxTransitions: 1000,
    minimumJointSuccess: f(729, 1000),
    maxJointStates: 100,
    maxJointTransitions: 1000,
  },
  maxTotalWork: 2000000,
};
test('explicit exact symbolic RM admission accepts a bound conservatively withheld on the same verified batch', () => {
  assert.equal(
    certifyMagicRmAdmission(r).status,
    'declared-symbolic-rm-deadline-quality-not-admitted',
  );
  const e = certifyMagicRmExactAdmission(r);
  assert.equal(e.status, 'exact-symbolic-rm-deadline-quality-admitted');
  if (e.status !== 'exact-symbolic-rm-deadline-quality-admitted')
    throw new Error('Expected exact admission');
  assert.deepEqual(e.probabilityDeadlinesAndNoConsumedLogicalError, f(729, 1000));
  assert.deepEqual(e.boundMagicDemandIds, ['a', 'b']);
  assert.equal(
    certifyMagicRmExactAdmission({ ...r, cohort: { ...r.cohort, maxJointTransitions: 1 } }).status,
    'joint-census-budget-exhausted',
  );
});

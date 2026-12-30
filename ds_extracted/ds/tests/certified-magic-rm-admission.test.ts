import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyMagicRmAdmission,
  type CertifiedMagicRmAdmissionRequest,
} from '../src/research/certified-magic-rm-admission.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const r: CertifiedMagicRmAdmissionRequest = {
  lowering: {
    logicalQubits: 2,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
    ],
    supply: {
      contextId: 'magic-rm',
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
    minimumJointSuccess: f(72, 100),
  },
  maxTotalWork: 2000000,
};
test('verified symbolic batch demands bind heterogeneous RM deadline and consumed-state quality admission', () => {
  const e = certifyMagicRmAdmission(r);
  assert.equal(e.status, 'declared-symbolic-rm-deadline-quality-admitted');
  assert.deepEqual(e.probabilityDeadlinesAndNoConsumedLogicalErrorLower, f(91, 125));
  assert.equal(e.cohort?.consumedStates, 2);
  assert.deepEqual(e.boundMagicDemandIds, ['a', 'b']);
  assert.equal(
    certifyMagicRmAdmission({ ...r, cohort: { ...r.cohort, minimumJointSuccess: f(729, 1000) } })
      .status,
    'declared-symbolic-rm-deadline-quality-not-admitted',
  );
  const no = certifyMagicRmAdmission({
    ...r,
    lowering: {
      ...r.lowering,
      cancelInverseCommutingRotations: true,
      operations: [
        { id: 'a', gate: 't', qubits: [0] },
        { id: 'b', gate: 'tdg', qubits: [0] },
      ],
    },
  });
  assert.equal(no.status, 'no-magic-demand');
  assert.deepEqual(no.probabilityDeadlinesAndNoConsumedLogicalErrorLower, f(1, 1));
  assert.equal(certifyMagicRmAdmission({ ...r, maxTotalWork: 1 }).status, 'work-budget-exhausted');
});

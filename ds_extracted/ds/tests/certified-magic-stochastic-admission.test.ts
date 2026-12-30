import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyMagicStochasticAdmission,
  type CertifiedMagicStochasticAdmissionRequest,
} from '../src/research/certified-magic-stochastic-admission.js';
const r: CertifiedMagicStochasticAdmissionRequest = {
  lowering: {
    logicalQubits: 2,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
    ],
    supply: {
      contextId: 'magic-cohort',
      factories: 2,
      factoryPeriodCycles: 3,
      measurementCycles: 1,
      maxExactTransitions: 100,
    },
    maxRationalBits: 256,
    maxWorkPerCheck: 10000,
    maxTotalWork: 1000000,
  },
  stochastic: {
    firstAttemptTick: 0,
    acceptanceNumerator: 1,
    acceptanceDenominator: 2,
    bufferCapacity: 2,
    initialStored: 0,
    minimumSuccessNumerator: 1,
    minimumSuccessDenominator: 2,
    maxIntegerBits: 256,
    maxDpStates: 1000,
    maxTransitions: 1000,
  },
  maxTotalWork: 2000000,
};
test('one verified two-rotation batch requires both accepted states by cycle zero, not mean rate', () => {
  const e = certifyMagicStochasticAdmission(r);
  assert.equal(e.status, 'declared-stochastic-magic-deadlines-not-admitted');
  assert.deepEqual(e.probabilityAllDeadlines, { numerator: '1', denominator: '4' });
  const certain = certifyMagicStochasticAdmission({
    ...r,
    stochastic: { ...r.stochastic, acceptanceNumerator: 2 },
  });
  assert.equal(certain.status, 'declared-stochastic-magic-deadlines-certified');
});
test('verified inverse gadget reduction generates no phantom magic demand', () => {
  const e = certifyMagicStochasticAdmission({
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
  assert.equal(e.status, 'no-magic-demand');
  assert.deepEqual(e.probabilityAllDeadlines, { numerator: '1', denominator: '1' });
  assert.equal(
    certifyMagicStochasticAdmission({ ...r, maxTotalWork: 1 }).status,
    'work-budget-exhausted',
  );
});

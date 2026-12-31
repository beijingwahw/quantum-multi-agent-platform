import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCertifiedMagicFactoryCohort,
  type CertifiedMagicFactoryCohortRequest,
} from '../src/research/certified-magic-factory-cohort.js';
const r: CertifiedMagicFactoryCohortRequest = {
  lowering: {
    logicalQubits: 2,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
    ],
    supply: {
      contextId: 'cohort-search',
      factoryPeriodCycles: 3,
      measurementCycles: 1,
      maxExactTransitions: 100,
    },
    maxRationalBits: 256,
    maxWorkPerCheck: 10000,
    maxTotalWork: 100000,
  },
  stochastic: {
    firstAttemptTick: 0,
    acceptanceNumerator: 1,
    acceptanceDenominator: 2,
    bufferCapacity: 3,
    initialStored: 0,
    minimumSuccessNumerator: 1,
    minimumSuccessDenominator: 2,
    maxIntegerBits: 256,
    maxDpStates: 1000,
    maxTransitions: 1000,
  },
  maximumFactories: 4,
  maxTotalWork: 1000000,
};
test('recomputed exact schedule and acceptance probability certify minimum three-factory cohort', () => {
  const e = selectCertifiedMagicFactoryCohort(r);
  assert.equal(e.status, 'minimum-certified-factory-cohort');
  assert.equal(e.selected?.factories, 3);
  assert.equal(e.attempts.length, 3);
  assert.equal(e.attempts[0]?.report?.status, 'declared-stochastic-magic-deadlines-not-admitted');
  assert.equal(e.attempts[1]?.report?.status, 'declared-stochastic-magic-deadlines-not-admitted');
});
test('no magic, strict makespan and bounded search remain distinct', () => {
  const e = selectCertifiedMagicFactoryCohort({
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
  assert.equal(e.status, 'no-magic-factory-required');
  assert.equal(e.selected?.factories, 0);
  assert.equal(
    selectCertifiedMagicFactoryCohort({ ...r, maximumMakespanCycles: 0 }).status,
    'no-admitted-declared-cohort',
  );
  assert.equal(
    selectCertifiedMagicFactoryCohort({ ...r, maxTotalWork: 1 }).status,
    'cohort-search-work-exhausted',
  );
});

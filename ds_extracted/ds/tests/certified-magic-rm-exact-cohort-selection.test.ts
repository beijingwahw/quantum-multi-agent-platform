import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCertifiedMagicRmCohort,
  selectCertifiedMagicRmExactCohort,
  type CertifiedMagicRmExactCohortSelectionRequest,
} from '../src/research/certified-magic-rm-cohort-selection.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const clean = Array.from({ length: 15 }, () => f(0, 1)),
  triple = Array.from({ length: 15 }, (_, i) => (i < 3 ? f(1, 10) : f(0, 1))),
  single = Array.from({ length: 15 }, (_, i) => (i === 0 ? f(27, 100) : f(0, 1)));
const r: CertifiedMagicRmExactCohortSelectionRequest = {
  lowering: {
    logicalQubits: 2,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
    ],
    supply: {
      contextId: 'rm-exact-select',
      factoryPeriodCycles: 3,
      measurementCycles: 1,
      maxExactTransitions: 100,
    },
    maxRationalBits: 256,
    maxWorkPerCheck: 10000,
    maxTotalWork: 1000000,
  },
  cohort: {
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
  candidates: [
    { id: 'quality', resourceCost: 2, profiles: [clean, single] },
    { id: 'cheap', resourceCost: 1, profiles: [clean, triple] },
  ],
  maxCandidateChecks: 2,
  maxWorkPerCandidate: 2000000,
  maxTotalWork: 4000000,
};
test('explicit exact ordered RM cohort selection certifies cheaper candidate conservative proof could not admit', () => {
  assert.equal(selectCertifiedMagicRmCohort(r).selected?.id, 'quality');
  const result = selectCertifiedMagicRmExactCohort(r);
  assert.equal(result.status, 'minimum-declared-cost-certified');
  assert.equal(result.selected?.id, 'cheap');
  assert.equal(result.checked.length, 1);
  assert.deepEqual(result.checked[0]?.lower, f(729, 1000));
  assert.equal(
    selectCertifiedMagicRmExactCohort({ ...r, cohort: { ...r.cohort, maxJointTransitions: 1 } })
      .status,
    'lower-cost-candidate-unresolved',
  );
});

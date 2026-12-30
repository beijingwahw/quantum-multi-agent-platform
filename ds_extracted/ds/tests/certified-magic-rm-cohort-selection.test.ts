import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCertifiedMagicRmCohort,
  type CertifiedMagicRmCohortSelectionRequest,
} from '../src/research/certified-magic-rm-cohort-selection.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
const clean = Array.from({ length: 15 }, () => f(0, 1)),
  triple = Array.from({ length: 15 }, (_, i) => (i < 3 ? f(1, 10) : f(0, 1))),
  single = Array.from({ length: 15 }, (_, i) => (i === 0 ? f(27, 100) : f(0, 1)));
const r: CertifiedMagicRmCohortSelectionRequest = {
  lowering: {
    logicalQubits: 2,
    operations: [
      { id: 'a', gate: 't', qubits: [0] },
      { id: 'b', gate: 't', qubits: [1] },
    ],
    supply: {
      contextId: 'rm-select',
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
  },
  candidates: [
    { id: 'quality', resourceCost: 2, profiles: [clean, single] },
    { id: 'cheap', resourceCost: 1, profiles: [clean, triple] },
  ],
  maxCandidateChecks: 2,
  maxWorkPerCandidate: 2000000,
  maxTotalWork: 4000000,
};
test('minimum declared RM factory cost distinguishes equal acceptance profiles with different accepted error quality', () => {
  const e = selectCertifiedMagicRmCohort(r);
  assert.equal(e.status, 'minimum-declared-cost-certified');
  assert.equal(e.selected?.id, 'quality');
  assert.deepEqual(
    e.checked.map((x) => x.id),
    ['cheap', 'quality'],
  );
  assert.deepEqual(
    e.checked.map((x) => x.lower),
    [f(91, 125), f(73, 100)],
  );
  assert.equal(
    selectCertifiedMagicRmCohort({ ...r, maxCandidateChecks: 1 }).status,
    'candidate-search-budget-exhausted',
  );
  assert.equal(
    selectCertifiedMagicRmCohort({ ...r, maxWorkPerCandidate: 1 }).status,
    'lower-cost-candidate-unresolved',
  );
});

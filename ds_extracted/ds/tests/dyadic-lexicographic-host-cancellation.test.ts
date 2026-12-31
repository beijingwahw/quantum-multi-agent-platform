import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDyadicLexicographicQuboHostAdmission } from '../src/research/dyadic-lexicographic-qubo-host-admission.js';
import { verifyDyadicLexicographicQuboHostAdmission } from '../src/research/dyadic-lexicographic-qubo-host-admission-replay.js';
test('exact rounded coefficients preserve tiny strict gap but explicit host summation erases it', () => {
  const r = {
    calibration: {
      variables: 2,
      criteria: [
        { id: 'primary', constant: 0, linear: [2 ** -52, -1], couplings: [] },
        { id: 'secondary', constant: 0, linear: [-1, 0], couplings: [] },
      ],
      additiveTolerance: 0,
      maximumStates: 4,
      maximumWork: 10000,
      maximumIntegerBits: 4096,
    },
    maximumHostWork: 10000,
  };
  const p = certifyDyadicLexicographicQuboHostAdmission(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.coefficientAudit.earlierPrioritiesPreservedWithinTolerance, true);
  assert.equal(p.certificate.hostAudit.earlierPrioritiesPreservedWithinTolerance, false);
  assert.equal(p.certificate.hostAudit.minimumEarlierPriorityViolationGapUnits, '0');
  assert.equal(p.certificate.admission, 'withhold-rounded-host-priority-guarantee');
  assert.equal(
    verifyDyadicLexicographicQuboHostAdmission(r, p).status,
    'verified-dyadic-lexicographic-host-admission-audit',
  );
});

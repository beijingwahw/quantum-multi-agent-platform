import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDyadicLexicographicQuboHostAdmission } from '../src/research/dyadic-lexicographic-qubo-host-admission.js';
import { verifyDyadicLexicographicQuboHostAdmission } from '../src/research/dyadic-lexicographic-qubo-host-admission-replay.js';
test('rounded host admission checks exact fractional strict priority gap and rejects coefficient tampering', () => {
  const r = {
    calibration: {
      variables: 2,
      criteria: [
        { id: 'priority', constant: 0, linear: [0.5, 0], couplings: [] },
        { id: 'cost', constant: 0, linear: [-2.25, 0.125], couplings: [] },
      ],
      additiveTolerance: 0.25,
      maximumStates: 4,
      maximumWork: 10000,
      maximumIntegerBits: 2048,
    },
    maximumHostWork: 10000,
  };
  const p = certifyDyadicLexicographicQuboHostAdmission(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.admission, 'earlier-priorities-preserved');
  assert.equal(p.certificate.hostAudit.everyToleranceResponseLexOptimal, false);
  assert.equal(
    verifyDyadicLexicographicQuboHostAdmission(r, p).status,
    'verified-dyadic-lexicographic-host-admission-audit',
  );
  assert.equal(
    verifyDyadicLexicographicQuboHostAdmission(r, {
      ...p,
      certificate: {
        ...p.certificate,
        roundedQubo: { ...p.certificate.roundedQubo, linear: [0.5, 0.125] },
      },
    }).status,
    'proof-mismatch',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDyadicLexicographicHostEvaluationSelection } from '../src/research/dyadic-lexicographic-host-evaluation-selection.js';
import { verifyDyadicLexicographicHostEvaluationSelection } from '../src/research/dyadic-lexicographic-host-evaluation-selection-replay.js';
test('matched evaluator census rejects sequential loss and admits a stable alternative', () => {
  const r = {
    host: {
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
    },
    maximumEvaluationWork: 10000,
  };
  const p = certifyDyadicLexicographicHostEvaluationSelection(r);
  assert.ok(p.certificate);
  assert.equal(
    p.certificate.rows.find((x) => x.method === 'sequential')
      ?.earlierPrioritiesPreservedWithinTolerance,
    false,
  );
  assert.equal(
    p.certificate.rows.find((x) => x.method === 'exact-dyadic-single-round')
      ?.earlierPrioritiesPreservedWithinTolerance,
    true,
  );
  assert.equal(p.certificate.selectedMethod, 'neumaier-compensated');
  assert.equal(
    verifyDyadicLexicographicHostEvaluationSelection(r, p).status,
    'verified-matched-lexicographic-host-evaluator-selection',
  );
  assert.equal(
    verifyDyadicLexicographicHostEvaluationSelection(r, {
      ...p,
      certificate: { ...p.certificate, selectedMethod: 'sequential' },
    }).status,
    'proof-mismatch',
  );
});

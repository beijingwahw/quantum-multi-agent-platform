import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyDyadicLexicographicQubo,
  type DyadicLexicographicQuboRequest,
} from '../src/research/dyadic-lexicographic-qubo-calibration.js';
import { verifyDyadicLexicographicQubo } from '../src/research/dyadic-lexicographic-qubo-calibration-replay.js';
test('fractional strict priority multiplier and independent exact binary64 coefficient replay', () => {
  const r: DyadicLexicographicQuboRequest = {
    variables: 2,
    criteria: [
      { id: 'priority', constant: 0, linear: [0.5, 0], couplings: [] },
      { id: 'cost', constant: 0, linear: [-2.25, 0.125], couplings: [] },
    ],
    additiveTolerance: 0.25,
    maximumStates: 4,
    maximumWork: 10000,
    maximumIntegerBits: 2048,
  };
  const p = certifyDyadicLexicographicQubo(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.weights, ['6', '1']);
  assert.deepEqual(p.certificate.stages[0]?.robustCriticalMultiplier, {
    numerator: '5',
    denominator: '1',
  });
  assert.equal(p.certificate.nearOptimalStates, 2);
  assert.equal(
    verifyDyadicLexicographicQubo(r, p).status,
    'verified-dyadic-lexicographic-QUBO-calibration',
  );
  assert.equal(
    verifyDyadicLexicographicQubo(r, {
      ...p,
      certificate: { ...p.certificate, weights: ['5', '1'] },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyDyadicLexicographicQubo({ ...r, maximumIntegerBits: 100 }).status,
    'dyadic-lexicographic-integer-budget-withheld',
  );
});

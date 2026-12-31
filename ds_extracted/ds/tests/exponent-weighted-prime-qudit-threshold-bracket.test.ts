import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExponentWeightedPrimeQuditThreshold } from '../src/research/exponent-weighted-prime-qudit-threshold-bracket.js';
import { verifyExponentWeightedPrimeQuditThreshold } from '../src/research/exponent-weighted-prime-qudit-threshold-bracket-replay.js';
const code = {
  prime: 7,
  rows: [Array<number>(7).fill(1), Array.from({ length: 7 }, (_, i) => i)],
  exponents: Array.from({ length: 7 }, (_, i) => (i * i + 1) % 7),
  punctures: [0],
};
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('independent exact transformed Bernstein certificate proves finite small uniform contraction interval and rejects endpoint above threshold', () => {
  const r = {
    spectrum: { code, maxStates: 343, maxTransitions: 10000, maxIntegerBits: 256 },
    maximumInputError: f(1, 10),
    maxRationalBits: 512,
    maximumCoefficientWork: 1000,
  };
  const e = certifyExponentWeightedPrimeQuditThreshold(r);
  assert.equal(e.certificate?.strictContractionProved, true);
  assert.equal(e.certificate?.globalThresholdEstablished, false);
  assert.equal(
    verifyExponentWeightedPrimeQuditThreshold(r, e).certificate?.strictContractionProved,
    true,
  );
  const high = { ...r, maximumInputError: f(1, 2) },
    h = certifyExponentWeightedPrimeQuditThreshold(high);
  assert.equal(h.certificate?.strictContractionProved, false);
  assert.equal(h.certificate?.endpointContractionViolated, true);
  assert.equal(
    verifyExponentWeightedPrimeQuditThreshold(high, h).certificate?.endpointContractionViolated,
    true,
  );
  assert.equal(
    certifyExponentWeightedPrimeQuditThreshold({ ...r, maximumCoefficientWork: 1 }).certificate,
    null,
  );
  assert.ok(e.certificate);
  const forged = { ...e, certificate: { ...e.certificate, bernsteinCoefficients: [f(1)] } };
  assert.equal(verifyExponentWeightedPrimeQuditThreshold(r, forged).status, 'proof-mismatch');
});

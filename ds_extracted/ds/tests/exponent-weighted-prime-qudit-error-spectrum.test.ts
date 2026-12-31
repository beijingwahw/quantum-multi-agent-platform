import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExponentWeightedPrimeQuditErrorSpectrum } from '../src/research/exponent-weighted-prime-qudit-error-spectrum.js';
import { verifyExponentWeightedPrimeQuditErrorSpectrum } from '../src/research/exponent-weighted-prime-qudit-error-spectrum-replay.js';
import { evaluateExponentWeightedPrimeQuditDistillation } from '../src/research/exponent-weighted-prime-qudit-distillation.js';
import { certifyExponentWeightedPrimeQuditLeadingErrors } from '../src/research/exponent-weighted-prime-qudit-leading-errors.js';
const code = {
  prime: 7,
  rows: [Array<number>(7).fill(1), Array.from({ length: 7 }, (_, i) => i)],
  exponents: Array.from({ length: 7 }, (_, i) => (i * i + 1) % 7),
  punctures: [0],
};
test('complete independently verified weighted uniform error spectrum agrees with leading distance coefficients and exact categorical curve', () => {
  const r = { code, maxStates: 343, maxTransitions: 10000, maxIntegerBits: 256 };
  const e = certifyExponentWeightedPrimeQuditErrorSpectrum(r);
  assert.ok(e.certificate);
  assert.equal(e.certificate.firstNontrivialWeight, 2);
  assert.equal(
    verifyExponentWeightedPrimeQuditErrorSpectrum(r, e).status,
    'verified-exact-weighted-uniform-Z-error-spectrum',
  );
  const leading = certifyExponentWeightedPrimeQuditLeadingErrors({
    distance: { code, cutoff: 2, maxSupportChecks: 100, maxEliminationWork: 100000 },
    maximumScalarRepresentatives: 100,
    maximumEnumerationWork: 10000,
  });
  assert.equal(
    e.certificate.spectrum[2]?.nontrivialLogicalVectors,
    leading.certificate?.nontrivialLogicalVectorsAtDistance,
  );
  const exact = evaluateExponentWeightedPrimeQuditDistillation({
    code,
    siteWeights: Array.from({ length: 6 }, () => [94, 1, 1, 1, 1, 1, 1]),
    maxStates: 49,
    maxTransitions: 10000,
    maxIntegerBits: 256,
  });
  const accepted = e.certificate.spectrum.reduce(
    (s, row) => s + BigInt(row.acceptedVectors) * 94n ** BigInt(6 - row.weight),
    0n,
  );
  const errors = e.certificate.spectrum.reduce(
    (s, row) => s + BigInt(row.nontrivialLogicalVectors) * 94n ** BigInt(6 - row.weight),
    0n,
  );
  assert.ok(exact.acceptance);
  assert.equal(
    BigInt(exact.acceptance.numerator) * 100n ** 6n,
    accepted * BigInt(exact.acceptance.denominator),
  );
  assert.ok(exact.conditionalAnyLogicalError);
  assert.equal(
    BigInt(exact.conditionalAnyLogicalError.numerator) * accepted,
    errors * BigInt(exact.conditionalAnyLogicalError.denominator),
  );
  const forged = structuredClone(e);
  forged.certificate.spectrum[2]!.nontrivialLogicalVectors = '0';
  assert.equal(verifyExponentWeightedPrimeQuditErrorSpectrum(r, forged).status, 'proof-mismatch');
});

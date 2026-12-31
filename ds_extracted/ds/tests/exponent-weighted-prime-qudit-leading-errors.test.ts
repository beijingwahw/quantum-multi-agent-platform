import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExponentWeightedPrimeQuditLeadingErrors } from '../src/research/exponent-weighted-prime-qudit-leading-errors.js';
import { verifyExponentWeightedPrimeQuditLeadingErrors } from '../src/research/exponent-weighted-prime-qudit-leading-errors-replay.js';
const code = {
  prime: 7,
  rows: [Array<number>(7).fill(1), Array.from({ length: 7 }, (_, i) => i)],
  exponents: Array.from({ length: 7 }, (_, i) => (i * i + 1) % 7),
  punctures: [0],
};
test('bounded scalar representative leading-error census matches full direct vector replay and fails closed on omitted work', () => {
  const r = {
    distance: { code, cutoff: 2, maxSupportChecks: 100, maxEliminationWork: 100000 },
    maximumScalarRepresentatives: 100,
    maximumEnumerationWork: 10000,
  };
  const e = certifyExponentWeightedPrimeQuditLeadingErrors(r);
  assert.equal(e.certificate?.minimumZDistance, 2);
  assert.equal(e.certificate?.scalarRepresentativePopulation, '90');
  assert.ok(BigInt(e.certificate.nontrivialLogicalVectorsAtDistance) > 0n);
  assert.equal(BigInt(e.certificate.nontrivialLogicalVectorsAtDistance) % 6n, 0n);
  assert.equal(
    verifyExponentWeightedPrimeQuditLeadingErrors(r, e, 1000, 10000).status,
    'verified-exact-weighted-leading-Z-error-counts',
  );
  assert.equal(
    verifyExponentWeightedPrimeQuditLeadingErrors(r, e, 539, 10000).status,
    'independent-leading-error-population-withheld',
  );
  const p = { ...r, maximumScalarRepresentatives: 89 };
  assert.equal(certifyExponentWeightedPrimeQuditLeadingErrors(p).certificate, null);
  assert.ok(e.certificate);
  const forged = {
    ...e,
    certificate: { ...e.certificate, nontrivialLogicalVectorsAtDistance: '0' },
  };
  assert.equal(
    verifyExponentWeightedPrimeQuditLeadingErrors(r, forged, 1000, 10000).status,
    'proof-mismatch',
  );
});

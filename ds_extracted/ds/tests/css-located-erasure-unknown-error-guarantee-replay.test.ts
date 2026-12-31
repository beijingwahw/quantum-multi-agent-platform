import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLocatedErasureUnknownError } from '../src/research/css-located-erasure-unknown-error-guarantee.js';
import { verifyCssLocatedErasureUnknownError } from '../src/research/css-located-erasure-unknown-error-guarantee-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  qubits: 7,
  xChecks: h,
  zChecks: h,
  locatedErasures: [],
  maximumUnknownErrors: 1,
  maximumRegions: 100,
  maximumRankWork: 100000,
};
test('independent explicit array region ranks verify both complete guarantees and counterexample regions', () => {
  const p = certifyCssLocatedErasureUnknownError(r);
  assert.equal(
    verifyCssLocatedErasureUnknownError(r, p).status,
    'verified-css-located-erasure-unknown-error-guarantee',
  );
  assert.equal(
    verifyCssLocatedErasureUnknownError({ ...r, maximumRegions: 20 }, p).status,
    'independent-css-located-erasure-region-census-withheld',
  );
  if (!p.certificate) return;
  assert.equal(
    verifyCssLocatedErasureUnknownError(r, {
      ...p,
      certificate: { ...p.certificate, regionsVisited: 20 },
    }).status,
    'proof-mismatch',
  );
  for (let mask = 0; mask < 128; mask++) {
    const locatedErasures = Array.from({ length: 7 }, (_, i) => i).filter((i) => mask & (1 << i));
    const m = { ...r, locatedErasures };
    const q = certifyCssLocatedErasureUnknownError(m),
      v = verifyCssLocatedErasureUnknownError(m, q);
    assert.equal(
      v.status,
      q.status === 'certified-css-located-erasure-unknown-error-guarantee'
        ? 'verified-css-located-erasure-unknown-error-guarantee'
        : 'verified-css-located-erasure-counterexample-region',
    );
  }
});

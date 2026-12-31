import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLocatedErasureUnknownError } from '../src/research/css-located-erasure-unknown-error-guarantee.js';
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
test('fixed located erasure mixed unknown-error guarantee enumerates all maximal difference regions', () => {
  const p = certifyCssLocatedErasureUnknownError(r);
  assert.equal(p.status, 'certified-css-located-erasure-unknown-error-guarantee');
  assert.equal(p.certificate?.regionsVisited, 21);
  assert.equal(
    certifyCssLocatedErasureUnknownError({ ...r, locatedErasures: [0], maximumUnknownErrors: 1 })
      .status,
    'certified-css-located-erasure-counterexample-region',
  );
  assert.equal(
    certifyCssLocatedErasureUnknownError({ ...r, locatedErasures: [0, 1], maximumUnknownErrors: 0 })
      .status,
    'certified-css-located-erasure-unknown-error-guarantee',
  );
  assert.equal(
    certifyCssLocatedErasureUnknownError({ ...r, maximumRegions: 20 }).status,
    'css-located-erasure-region-census-withheld',
  );
});
test('fixed erasure geometry certifies beyond global worst-case 2t+e for a disjoint Bell stabilizer pair', () => {
  const checks = [...h.map((x) => x + '00'), '000000011'];
  const m = {
    qubits: 9,
    xChecks: checks,
    zChecks: checks,
    locatedErasures: [7, 8],
    maximumUnknownErrors: 1,
    maximumRegions: 100,
    maximumRankWork: 100000,
  };
  const p = certifyCssLocatedErasureUnknownError(m);
  assert.equal(p.status, 'certified-css-located-erasure-unknown-error-guarantee');
  assert.equal(p.certificate?.regionsVisited, 21);
  assert.equal(p.certificate?.encodedQubits, 1);
});

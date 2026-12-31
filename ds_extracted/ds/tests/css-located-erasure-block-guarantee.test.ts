import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLocatedErasureBlockGuarantee } from '../src/research/css-located-erasure-block-guarantee.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '0000000'), ...h.map((x) => '0000000' + x)];
const geometry = {
  qubits: 14,
  xChecks: checks,
  zChecks: checks,
  locatedErasures: [],
  maximumUnknownErrors: 1,
  maximumRegions: 42,
  maximumRankWork: 100000,
};
const r = {
  geometry,
  blocks: [
    { id: 'a', qubits: [0, 1, 2, 3, 4, 5, 6] },
    { id: 'b', qubits: [7, 8, 9, 10, 11, 12, 13] },
  ],
  maximumDecompositionWork: 100000,
};
test('verified direct-sum CSS blocks reduce maximal support region census from 91 to 42', () => {
  const p = certifyCssLocatedErasureBlockGuarantee(r);
  assert.equal(p.status, 'certified-css-located-erasure-block-guarantee');
  assert.equal(p.certificate?.encodedQubits, 2);
  assert.equal(p.certificate?.regionsCharged, 42);
  assert.equal(
    certifyCssLocatedErasureBlockGuarantee({ ...r, geometry: { ...geometry, maximumRegions: 41 } })
      .status,
    'css-located-erasure-block-guarantee-withheld',
  );
  const mixed = {
    ...r,
    blocks: [
      { id: 'a', qubits: [7, 1, 2, 3, 4, 5, 6] },
      { id: 'b', qubits: [0, 8, 9, 10, 11, 12, 13] },
    ],
  };
  assert.equal(
    certifyCssLocatedErasureBlockGuarantee(mixed).status,
    'css-located-erasure-block-guarantee-withheld',
  );
  assert.equal(
    certifyCssLocatedErasureBlockGuarantee({
      ...r,
      geometry: { ...geometry, locatedErasures: [0] },
    }).status,
    'certified-css-located-erasure-block-counterexample',
  );
});

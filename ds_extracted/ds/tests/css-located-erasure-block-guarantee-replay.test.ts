import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLocatedErasureBlockGuarantee } from '../src/research/css-located-erasure-block-guarantee.js';
import { verifyCssLocatedErasureBlockGuarantee } from '../src/research/css-located-erasure-block-guarantee-replay.js';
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
test('independent explicit rank factorization and cumulative local proof replay reject tampered block partitions and budget', () => {
  const p = certifyCssLocatedErasureBlockGuarantee(r);
  assert.equal(
    verifyCssLocatedErasureBlockGuarantee(r, p).status,
    'verified-css-located-erasure-block-guarantee',
  );
  if (p.status !== 'certified-css-located-erasure-block-guarantee') return;
  assert.equal(
    verifyCssLocatedErasureBlockGuarantee(r, {
      ...p,
      certificate: { ...p.certificate, rows: p.certificate.rows.slice(1) },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyCssLocatedErasureBlockGuarantee(
      { ...r, geometry: { ...geometry, maximumRegions: 41 } },
      p,
    ).status,
    'proof-mismatch',
  );
  const bad = { ...r, geometry: { ...geometry, locatedErasures: [0] } };
  assert.equal(
    verifyCssLocatedErasureBlockGuarantee(bad, certifyCssLocatedErasureBlockGuarantee(bad)).status,
    'verified-css-located-erasure-block-counterexample',
  );
});

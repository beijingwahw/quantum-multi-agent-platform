import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteSyndromeRepresentativeContraction } from '../src/research/css-finite-syndrome-representative-contraction.js';
import { verifyCssFiniteSyndromeRepresentativeContraction } from '../src/research/css-finite-syndrome-representative-contraction-replay.js';
const r = {
  checkRows: ['110', '011'],
  dataGraph: {
    vertices: 3,
    edges: [
      { u: 0, v: 1 },
      { u: 1, v: 2 },
    ],
    scale: 2,
    maxConnectedSubsets: 10,
    maxGraphWork: 100,
  },
  checkGraph: {
    vertices: 2,
    edges: [{ u: 0, v: 1 }],
    scale: 2,
    maxConnectedSubsets: 10,
    maxGraphWork: 100,
  },
  decoder: [
    { syndrome: '00', correction: '000' },
    { syndrome: '10', correction: '100' },
    { syndrome: '01', correction: '001' },
    { syndrome: '11', correction: '010' },
  ],
  inputClosenessCap: 1,
  measurementClosenessCap: 1,
  residualClosenessCap: 0,
  maxCensusWork: 1000,
};
test('column dynamic program and connected growth replay reconstruct exact nontrivial syndrome contraction', () => {
  const p = certifyCssFiniteSyndromeRepresentativeContraction(r);
  assert.equal(p.certificate?.eligiblePairs, 12);
  assert.equal(
    verifyCssFiniteSyndromeRepresentativeContraction(r, p, 1000).status,
    'verified-finite-syndrome-contraction-census',
  );
  assert.equal(
    verifyCssFiniteSyndromeRepresentativeContraction(r, p, 1).status,
    'replay-budget-exhausted',
  );
  const q = structuredClone(p);
  if (!q.certificate) throw new Error('missing certificate');
  q.certificate.violations = 0;
  assert.equal(
    verifyCssFiniteSyndromeRepresentativeContraction(r, q, 1000).status,
    'proof-mismatch',
  );
});

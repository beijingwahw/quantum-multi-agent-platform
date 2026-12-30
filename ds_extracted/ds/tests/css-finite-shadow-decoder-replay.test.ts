import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeCssFiniteShadow } from '../src/research/css-finite-shadow-decoder.js';
import { verifyCssFiniteShadowDecoder } from '../src/research/css-finite-shadow-decoder-replay.js';
const r = {
  qubits: 3,
  checkRows: ['110', '011'],
  dataScale: 2,
  syndromeScale: 2,
  maximumDataCloseness: 1,
  measuredSyndromes: ['00', '10', '01', '11'],
  maxConnectedSubsets: 100,
  maxGraphWork: 1000,
  maxShadowWork: 10000,
};
test('independent combined lexicographic population verifies finite two-stage shadow correction', () => {
  const p = decodeCssFiniteShadow(r);
  assert.equal(verifyCssFiniteShadowDecoder(r, p, 10000).status, 'verified-exact-finite');
  assert.equal(verifyCssFiniteShadowDecoder(r, p, 1).status, 'shadow-replay-work-exhausted');
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  bad.certificate.rows[1]!.dataCorrection = '000';
  assert.equal(verifyCssFiniteShadowDecoder(r, bad, 10000).status, 'proof-mismatch');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteConnectedRegionCloseness } from '../src/research/finite-connected-region-closeness.js';
import { verifyFiniteConnectedRegionCloseness } from '../src/research/finite-connected-region-closeness-replay.js';
const r = {
  vertices: 4,
  edges: [
    { u: 0, v: 1 },
    { u: 1, v: 2 },
    { u: 2, v: 3 },
  ],
  scale: 2,
  maxConnectedSubsets: 100,
  maxGraphWork: 1000,
  maxClosenessWork: 1000,
  supports: ['1010', '1100'],
};
test('independent singleton region growth verifies maximal support intersections and rejects disconnected witness', () => {
  const p = certifyFiniteConnectedRegionCloseness(r);
  assert.equal(verifyFiniteConnectedRegionCloseness(r, p, 1000).status, 'verified-exact');
  assert.equal(
    verifyFiniteConnectedRegionCloseness(r, p, 1).status,
    'closeness-replay-work-exhausted',
  );
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  bad.certificate.supports[0]!.witnessRegion = '1010';
  assert.equal(verifyFiniteConnectedRegionCloseness(r, bad, 1000).status, 'proof-mismatch');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteConnectedRegionCloseness } from '../src/research/finite-connected-region-closeness.js';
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
  supports: ['1010', '1100', '1111', '0000'],
};
test('finite connected-region closeness distinguishes separated and adjacent support under same Hamming weight', () => {
  const p = certifyFiniteConnectedRegionCloseness(r);
  assert.equal(p.status, 'certified-exact');
  assert.equal(p.certificate?.connectedRegions, 7);
  assert.deepEqual(
    p.certificate?.supports.map((x) => x.closeness),
    [1, 2, 2, 0],
  );
  const larger = certifyFiniteConnectedRegionCloseness({ ...r, scale: 3 });
  assert.equal(larger.certificate?.supports[0]?.closeness, 2);
  assert.equal(
    certifyFiniteConnectedRegionCloseness({ ...r, maxGraphWork: 1 }).status,
    'graph-reference-withheld',
  );
  assert.equal(
    certifyFiniteConnectedRegionCloseness({ ...r, maxClosenessWork: 1 }).status,
    'closeness-work-exhausted',
  );
});

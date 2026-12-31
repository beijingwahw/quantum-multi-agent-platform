import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyGoldilocksLayerSymmetry as verify,
  type GoldilocksLayerUpdate,
} from '../src/research/goldilocks-layer-symmetry.js';
const layer = (parity: number, rule: GoldilocksLayerUpdate['rule']) =>
  Array.from({ length: 6 }, (_, i) => ({
    site: 2 * i + parity,
    rule,
    cosHalfNumerator: 3,
    sinHalfNumerator: 4,
    denominator: 5,
  }));
const common = { contextId: 'symmetry', ringQubits: 12, currentDistance: 4 };
test('homogeneous rule mixing preserves certified translation islands while dropping domain-wall conservation', () => {
  const g = verify({ ...common, layers: [layer(0, 'goldilocks'), layer(1, 'goldilocks')] });
  assert.equal(g.currentIslandsCertified, true);
  assert.equal(g.domainWallInvariant, true);
  const x = verify({ ...common, layers: [layer(0, 'goldilocks'), layer(1, 'pxp')] });
  assert.equal(x.currentIslandsCertified, true);
  assert.equal(x.domainWallInvariant, false);
});
test('incomplete or inhomogeneous orbits cannot assert translation symmetry', () => {
  const g = verify({ ...common, layers: [layer(0, 'goldilocks').slice(0, 5)] });
  assert.equal(g.twoSiteTranslationProved, false);
  assert.equal(g.domainWallInvariant, true);
  const x = layer(0, 'goldilocks');
  x[0] = { ...x[0]!, cosHalfNumerator: 4, sinHalfNumerator: 3 };
  assert.equal(verify({ ...common, layers: [x] }).currentIslandsCertified, false);
  assert.throws(
    () => verify({ ...common, layers: [[...layer(0, 'goldilocks'), layer(1, 'pxp')[0]!]] }),
    /parities/,
  );
});

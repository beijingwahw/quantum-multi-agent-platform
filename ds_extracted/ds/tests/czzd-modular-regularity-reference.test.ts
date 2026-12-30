import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdModularRegularityReference } from '../src/research/czzd-modular-regularity-reference.js';
test('reproduce all 256 finite-field Cayley signed-inverse determinant witnesses and Eq C7 product 553', () => {
  const a = certifyCzzdModularRegularityReference();
  assert.equal(a.certificate.positiveDeterminantProduct, 553);
  assert.equal(a.certificate.signMasks.length, 256);
  assert.ok(
    a.certificate.signMasks.every((x) => x.plusDeterminant !== 0 && x.minusDeterminant !== 0),
  );
  assert.equal(a.certificate.pairedTransposeIdentity, true);
  assert.equal(a.certificate.basisCubicRegularityEstablished, false);
});

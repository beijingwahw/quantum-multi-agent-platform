import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdExactReferenceMidpointSign } from '../src/research/czzd-exact-reference-midpoint-sign.js';
test('actual exact reference at X has one independently replayed root of negative sign', () => {
  const p = certifyCzzdExactReferenceMidpointSign();
  assert.equal(p.status, 'certified-exact-reference-midpoint-sign-product');
  assert.deepEqual(p.certificate?.signs, ['negative']);
  assert.equal(p.certificate?.product, -1);
  assert.equal(p.certificate?.compatibleAxisCoordinatesRecovered, false);
  assert.equal(p.certificate?.universalParameterSynthesisEstablished, false);
});

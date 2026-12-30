import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdExactReferenceEndpointSign } from '../src/research/czzd-exact-reference-endpoint-sign.js';
test('actual four-reflection reference at Z has three exact independently replayed balanced signs and product +1', () => {
  const p = certifyCzzdExactReferenceEndpointSign('Z');
  assert.equal(p.status, 'certified-exact-reference-endpoint-sign-product');
  assert.deepEqual(p.certificate?.signs, ['negative', 'negative', 'positive']);
  assert.equal(p.certificate?.product, 1);
  assert.equal(p.certificate?.compatibleAxisCoordinatesRecovered, false);
});

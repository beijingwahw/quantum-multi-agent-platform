import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdExactReferenceEndpointSign } from '../src/research/czzd-exact-reference-endpoint-sign.js';
test('reversed exact reference output endpoint -Z has opposite independently certified sign product', () => {
  const p = certifyCzzdExactReferenceEndpointSign('-Z');
  assert.equal(p.status, 'certified-exact-reference-endpoint-sign-product');
  assert.deepEqual(p.certificate?.signs, ['negative', 'positive', 'positive']);
  assert.equal(p.certificate?.product, -1);
  assert.equal(p.certificate?.universalParameterSynthesisEstablished, false);
});

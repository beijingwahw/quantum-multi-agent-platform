import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBinaryExtensionField } from '../src/research/binary-extension-field.js';
test('GF(16) and GF(64) primitive polynomials yield exact multiplicative and Hermitian arithmetic', () => {
  for (const r of [
    { degree: 4, modulus: 0b10011 },
    { degree: 6, modulus: 0b1000011 },
  ]) {
    const f = createBinaryExtensionField(r);
    assert.equal(f.primitive(2), true);
    for (let x = 1; x < f.size; x++) {
      assert.equal(f.multiply(x, f.inverse(x)), 1);
      assert.equal(f.conjugate(f.conjugate(x)), x);
      for (let y = 0; y < f.size; y++) assert.equal(f.multiply(x, y), f.multiply(y, x));
    }
  }
  assert.throws(() => createBinaryExtensionField({ degree: 4, modulus: 0b10101 }), /reducible/);
});

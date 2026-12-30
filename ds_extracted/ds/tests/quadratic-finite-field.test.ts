import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQuadraticFiniteField } from '../src/research/quadratic-finite-field.js';
test('GF(4) x²+x+1 and GF(9) x²+1 satisfy exact inverses and Frobenius involution', () => {
  for (const r of [
    { prime: 2, linear: 1, constant: 1 },
    { prime: 3, linear: 0, constant: 1 },
  ]) {
    const f = createQuadraticFiniteField(r);
    for (let x = 0; x < f.size; x++) {
      assert.equal(f.add(x, f.negate(x)), 0);
      assert.equal(f.conjugate(f.conjugate(x)), x);
      if (x === 0) continue;
      assert.equal(f.multiply(x, f.inverse(x)), 1);
      assert.equal(f.power(x, f.size - 1), 1);
    }
    for (let x = 0; x < f.size; x++)
      for (let y = 0; y < f.size; y++)
        for (let z = 0; z < f.size; z++)
          assert.equal(f.multiply(x, f.add(y, z)), f.add(f.multiply(x, y), f.multiply(x, z)));
  }
});
test('reject reducible extension and invalid canonical elements', () => {
  assert.throws(
    () => createQuadraticFiniteField({ prime: 2, linear: 0, constant: 1 }),
    /reducible/,
  );
  const f = createQuadraticFiniteField({ prime: 2, linear: 1, constant: 1 });
  assert.throws(() => f.multiply(4, 1), /canonical/);
  assert.equal(f.multiply(2, 2), 3);
  assert.equal(f.hermitianInnerProduct([2, 1], [2, 1]), 0);
});

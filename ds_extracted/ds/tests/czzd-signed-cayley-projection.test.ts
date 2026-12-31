import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectCzzdSignedCayleyToSU8 } from '../src/research/czzd-signed-cayley-projection.js';
const matrix = (k: number) =>
  Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? String(k) : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  );
test('signed Cayley projection handles singular unshifted inverse, nonunitary input and exact SU8 identity', () => {
  const a = projectCzzdSignedCayleyToSU8({ approximation: matrix(-1), maxRationalBits: 1024 });
  assert.deepEqual(a.certificate.signs, Array(8).fill(-1));
  assert.deepEqual(a.certificate.frobeniusSquaredToInput, { numerator: '0', denominator: '1' });
  assert.equal(a.certificate.exactSpecialUnitary, true);
  const b = projectCzzdSignedCayleyToSU8({ approximation: matrix(2), maxRationalBits: 1024 });
  assert.deepEqual(b.certificate.matrix, matrix(1));
  assert.deepEqual(b.certificate.frobeniusSquaredToInput, { numerator: '8', denominator: '1' });
  assert.equal(b.certificate.modularRegularityEstablished, false);
});
test('complex off-diagonal approximate target returns exact special-unitary rational matrix', () => {
  const m = matrix(1);
  m[0]![1] = { realNumerator: '1', imaginaryNumerator: '2', denominator: '10' };
  const a = projectCzzdSignedCayleyToSU8({ approximation: m, maxRationalBits: 1024 });
  assert.equal(a.certificate.exactSpecialUnitary, true);
  assert.notEqual(a.certificate.frobeniusSquaredToInput.numerator, '0');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isolateCzzdRationalProjectiveCubicRoots } from '../src/research/czzd-rational-projective-cubic-roots.js';
import { verifyCzzdRationalProjectiveCubicRoots } from '../src/research/czzd-rational-projective-cubic-roots-replay.js';
const req = (x: number[]) => ({
  homogeneousCoefficients: x.map((n) => ({ numerator: String(n), denominator: '1' })),
  intervalPrecisionBits: 8,
  maxBisections: 1000,
  maxRationalBits: 1024,
});
test('independent discriminant and sign brackets verify complete cubic roots and reject forged intervals', () => {
  for (const coefficients of [
    [0, -1, 0, 1],
    [1, -2, 1, 0],
    [1, 0, 0, 1],
    [1, 0, 1, 0],
    [1, 0, 0, 0],
  ]) {
    const r = req(coefficients),
      p = isolateCzzdRationalProjectiveCubicRoots(r);
    assert.equal(
      verifyCzzdRationalProjectiveCubicRoots(r, p).status,
      'verified-exact-projective-real-root-set',
    );
  }
  const r = req([0, -1, 0, 1]),
    p = isolateCzzdRationalProjectiveCubicRoots(r);
  if (!p.certificate) throw new Error('missing roots');
  p.certificate.intervals[0]!.left = { numerator: '10', denominator: '1' };
  assert.equal(verifyCzzdRationalProjectiveCubicRoots(r, p).status, 'proof-mismatch');
});

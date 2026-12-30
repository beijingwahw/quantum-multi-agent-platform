import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isolateCzzdRationalProjectiveCubicRoots } from '../src/research/czzd-rational-projective-cubic-roots.js';
const req = (x: number[]) => ({
  homogeneousCoefficients: x.map((n) => ({ numerator: String(n), denominator: '1' })),
  intervalPrecisionBits: 8,
  maxBisections: 1000,
  maxRationalBits: 1024,
});
test('exact Sturm isolates three roots with split-boundary zero once, repeated roots and infinity separately', () => {
  const p = isolateCzzdRationalProjectiveCubicRoots(req([0, -1, 0, 1]));
  assert.equal(p.certificate?.finiteDistinctRealRoots, 3);
  assert.equal(p.certificate?.intervals.length, 3);
  assert.equal(p.certificate?.intervalConvention, '(left,right]');
  const q = isolateCzzdRationalProjectiveCubicRoots(req([1, -2, 1, 0]));
  assert.equal(q.certificate?.finiteDistinctRealRoots, 1);
  assert.equal(q.certificate?.finiteRepeatedRootExists, true);
  assert.equal(q.certificate?.infinityRootMultiplicity, 1);
  assert.equal(q.certificate?.projectiveDistinctRealRoots, 2);
  const z = isolateCzzdRationalProjectiveCubicRoots(req([1, 0, 0, 0]));
  assert.equal(z.certificate?.finiteDistinctRealRoots, 0);
  assert.equal(z.certificate?.infinityRootMultiplicity, 3);
  assert.equal(
    isolateCzzdRationalProjectiveCubicRoots({ ...req([0, -1, 0, 1]), maxBisections: 1 }).status,
    'root-isolation-budget-exhausted',
  );
});

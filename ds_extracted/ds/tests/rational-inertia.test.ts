import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  integerSymmetricInertia,
  integerSymmetricEigenvalueIntervals,
  SPECTRAL_INTERVAL_SCALE as S,
} from '../src/utils/rational-inertia.js';
test('exact inertia handles zero diagonal 2x2 pivots, repeated nulls and mixed signs', () => {
  assert.deepEqual(
    integerSymmetricInertia([
      [0n, 3n, 0n],
      [3n, 0n, 0n],
      [0n, 0n, 0n],
    ]),
    { negative: 1, positive: 1, zero: 1 },
  );
  assert.deepEqual(
    integerSymmetricInertia([
      [1n, 1n],
      [1n, 1n],
    ]),
    { negative: 0, positive: 1, zero: 1 },
  );
  assert.deepEqual(
    integerSymmetricInertia([
      [0n, 2n, 1n],
      [2n, 0n, 3n],
      [1n, 3n, 0n],
    ]),
    { negative: 2, positive: 1, zero: 0 },
  );
  assert.throws(
    () =>
      integerSymmetricInertia([
        [1n, 2n],
        [0n, 1n],
      ]),
    /Asymmetric/,
  );
});
test('sqrt2 and repeated eigenvalues are rigorously enclosed', () => {
  const r = integerSymmetricEigenvalueIntervals([
    [1n, 1n],
    [1n, -1n],
  ]);
  assert.ok(r[0]!.lower * r[0]!.lower >= 2n * S * S && r[0]!.upper * r[0]!.upper <= 2n * S * S);
  assert.ok(r[1]!.lower * r[1]!.lower <= 2n * S * S && r[1]!.upper * r[1]!.upper >= 2n * S * S);
  const d = integerSymmetricEigenvalueIntervals([
    [2n, 0n, 0n],
    [0n, -3n, 0n],
    [0n, 0n, 2n],
  ]);
  for (const [i, v] of [-3n, 2n, 2n].entries())
    assert.ok(d[i]!.lower <= v * S && d[i]!.upper >= v * S);
});

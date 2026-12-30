import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  encodeCzzdRationalSphereChart,
  decodeCzzdRationalSpherePoint,
} from '../src/research/czzd-rational-sphere-codec.js';
test('exact sphere chart codec covers all CZZD sphere dimensions, negative poles and rational round trips', () => {
  const r = {
    dimension: 1 as const,
    pivot: 0,
    hemisphereSign: 1 as const,
    chartNumerators: ['1'],
    chartDenominator: '2',
    maxIntegerBits: 100,
  };
  const a = encodeCzzdRationalSphereChart(r);
  assert.deepEqual(a.point, { numerators: ['3', '4'], denominator: '5' });
  for (const point of [
    a.point,
    { numerators: ['0', '-1'], denominator: '1' },
    { numerators: ['3', '0', '4'], denominator: '5' },
    { numerators: ['1', '-1', '1', '-1'], denominator: '2' },
  ]) {
    const d = decodeCzzdRationalSpherePoint(point, 100);
    assert.deepEqual(encodeCzzdRationalSphereChart(d.chart).point, point);
  }
  assert.throws(
    () => decodeCzzdRationalSpherePoint({ numerators: ['1', '1'], denominator: '1' }, 100),
    /unit sphere/,
  );
});

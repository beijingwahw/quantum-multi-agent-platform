import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  encodeCzzdRationalChartManifest,
  compileCzzdRationalChartManifest,
} from '../src/research/czzd-rational-chart-manifest.js';
import type { CzzdRationalTemplateRequest } from '../src/research/czzd-rational-template.js';
const p = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = p(1, 0),
  id3 = p(1, 0, 0),
  id4 = p(1, 0, 0, 0),
  rot = { numerators: ['3', '4'], denominator: '5' };
const template: CzzdRationalTemplateRequest = {
  q1Initial: id4,
  q1FinalZ: rot,
  q1FinalY: rot,
  q2XY: Array.from({ length: 8 }, () => id3),
  q2Final: id4,
  q3XY: Array.from({ length: 5 }, () => id3),
  q3K5: id4,
  q3Y: [id2, id2],
  q3Final: id4,
  couplings: Array.from({ length: 8 }, (_, k) =>
    Array.from({ length: 3 }, (_, j) =>
      (k === 2 && j === 1) || (k === 5 && j === 0) || (k === 6 && j === 0) ? null : id2,
    ),
  ),
  maxRationalBits: 1024,
};
test('42-factor manifest exactly accounts for CZZD 63-dimensional template and rejects fixed-slot overrides', () => {
  const a = encodeCzzdRationalChartManifest(template);
  assert.equal(a.certificate.factors, 42);
  assert.equal(a.certificate.realDimension, 63);
  assert.deepEqual(a.certificate.template, template);
  const reverse = compileCzzdRationalChartManifest({
    ...a.manifest,
    factors: [...a.manifest.factors].reverse(),
  });
  assert.equal(reverse.certificate.modelDigest, a.certificate.modelDigest);
  const forged = structuredClone(a.manifest);
  forged.factors[0]!.id = 'A6.12';
  assert.throws(() => compileCzzdRationalChartManifest(forged), /fixed/);
});

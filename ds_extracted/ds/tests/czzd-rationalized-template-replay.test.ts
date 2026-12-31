import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template.js';
import { verifyCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template-replay.js';
import type { CzzdRationalTemplateRequest } from '../src/research/czzd-rational-template.js';
const p = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = p(1, 0),
  id3 = p(1, 0, 0),
  id4 = p(1, 0, 0, 0),
  rot = { numerators: ['3', '4'], denominator: '5' };
const template: CzzdRationalTemplateRequest = {
  q1Initial: p(0, 1, 0, 0),
  q1FinalZ: rot,
  q1FinalY: rot,
  q2XY: Array.from({ length: 8 }, () => id3),
  q2Final: id4,
  q3XY: Array.from({ length: 5 }, () => id3),
  q3K5: id4,
  q3Y: [rot, id2],
  q3Final: id4,
  couplings: Array.from({ length: 8 }, (_, k) =>
    Array.from({ length: 3 }, (_, j) =>
      (k === 2 && j === 1) || (k === 5 && j === 0) || (k === 6 && j === 0)
        ? null
        : k === 0
          ? rot
          : id2,
    ),
  ),
  maxRationalBits: 1024,
};
test('direct C0 diagonal replay matches output-conjugation rationalization for noncommuting final rotations', () => {
  const r = { template, maxTemplateReplayProducts: 20_000 },
    p = evaluateCzzdRationalizedTemplate(r);
  assert.equal(
    verifyCzzdRationalizedTemplate(r, p, 20_000).status,
    'verified-exact-rationalized-template',
  );
  assert.equal(verifyCzzdRationalizedTemplate(r, p, 1).status, 'replay-product-budget-exhausted');
  const forged = structuredClone(p);
  if (!forged.certificate) throw new Error('missing certificate');
  forged.certificate.matrix[0]![0] = {
    realNumerator: '42',
    imaginaryNumerator: '0',
    denominator: '1',
  };
  assert.equal(verifyCzzdRationalizedTemplate(r, forged, 20_000).status, 'proof-mismatch');
});

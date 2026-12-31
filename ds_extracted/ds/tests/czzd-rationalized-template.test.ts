import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template.js';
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
test('C34 fixed quarter phase is absorbed into shifted final-Z coordinate without approximating sqrt2', () => {
  const p = evaluateCzzdRationalizedTemplate({ template, maxTemplateReplayProducts: 20_000 });
  assert.equal(p.status, 'evaluated-exact-rationalized-template');
  assert.equal(p.certificate?.exactGramIdentity, true);
  assert.equal(p.certificate?.finalZConvention, 'betaPrime=beta+pi/4');
  assert.ok(
    p.certificate?.matrix.every((row) => row.every((x) => typeof x.denominator === 'string')),
  );
  assert.equal(
    evaluateCzzdRationalizedTemplate({ template, maxTemplateReplayProducts: 1 }).status,
    'base-template-replay-withheld',
  );
});

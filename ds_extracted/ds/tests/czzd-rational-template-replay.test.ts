import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateCzzdRationalTemplate,
  type CzzdRationalTemplateRequest,
} from '../src/research/czzd-rational-template.js';
import { verifyCzzdRationalTemplate } from '../src/research/czzd-rational-template-replay.js';
const p = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = p(1, 0),
  id3 = p(1, 0, 0),
  id4 = p(1, 0, 0, 0),
  rot = { numerators: ['3', '4'], denominator: '5' };
const r: CzzdRationalTemplateRequest = {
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
test('dense tensor replay matches exact noncommuting CZZD template and rejects altered matrix/global scale', () => {
  const a = evaluateCzzdRationalTemplate(r);
  assert.equal(verifyCzzdRationalTemplate(r, a, 20_000).status, 'verified-exact-rational-template');
  assert.equal(verifyCzzdRationalTemplate(r, a, 1).status, 'replay-product-budget-exhausted');
  const forged = structuredClone(a);
  forged.certificate.unscaledMatrix[0]![0] = {
    realNumerator: '999',
    imaginaryNumerator: '0',
    denominator: '1',
  };
  assert.equal(verifyCzzdRationalTemplate(r, forged, 20_000).status, 'proof-mismatch');
});

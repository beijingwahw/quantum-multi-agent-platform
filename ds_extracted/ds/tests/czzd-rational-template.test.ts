import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateCzzdRationalTemplate,
  type CzzdRationalTemplateRequest,
} from '../src/research/czzd-rational-template.js';
const point = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = point(1, 0),
  id3 = point(1, 0, 0),
  id4 = point(1, 0, 0, 0);
const r: CzzdRationalTemplateRequest = {
  q1Initial: id4,
  q1FinalZ: id2,
  q1FinalY: id2,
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
test('exact CZZD Fig 1 template retains fixed pi/4 scaling, fixed gates and global phase', () => {
  const p = evaluateCzzdRationalTemplate(r);
  assert.equal(p.certificate.adjustableRealDimension, 63);
  assert.equal(p.certificate.scaledGramExactlyTwiceIdentity, true);
  assert.equal(p.certificate.globalScale, '1/sqrt(2)');
  assert.equal(p.certificate.activeVariablePairs, 0);
  assert.equal(p.certificate.unscaledMatrix.length, 8);
  assert.equal(p.certificate.universalParameterSynthesisEstablished, false);
  const q = evaluateCzzdRationalTemplate({ ...r, q1Initial: point(-1, 0, 0, 0) });
  assert.notEqual(p.certificate.matrixDigest, q.certificate.matrixDigest);
  assert.throws(
    () => evaluateCzzdRationalTemplate({ ...r, q1Initial: point(1, 1, 0, 0) }),
    /normalized/,
  );
  const c = r.couplings.map((x) => [...x]);
  c[5]![0] = id2;
  assert.throws(() => evaluateCzzdRationalTemplate({ ...r, couplings: c }), /overridden/);
});
test('noncommuting local rotation and simultaneous independent pair points maintain exact scaled Gram', () => {
  const c = r.couplings.map((x) => [...x]),
    rot = { numerators: ['3', '4'], denominator: '5' };
  c[0] = [rot, rot, rot];
  const p = evaluateCzzdRationalTemplate({
    ...r,
    couplings: c,
    q1FinalY: rot,
    q1FinalZ: rot,
    q2Final: { numerators: ['0', '3', '4', '0'], denominator: '5' },
  });
  assert.equal(p.certificate.activeVariablePairs, 3);
  assert.equal(p.certificate.scaledGramExactlyTwiceIdentity, true);
});

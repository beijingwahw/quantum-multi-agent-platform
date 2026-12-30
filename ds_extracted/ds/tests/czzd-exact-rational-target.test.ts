import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditCzzdExactRationalSU8,
  certifyCzzdExactRationalTarget,
} from '../src/research/czzd-exact-rational-target.js';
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
test('exact SU8 target audit distinguishes unitary with determinant minus one and admits verified declared matrix', () => {
  const identity = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? '1' : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  );
  assert.equal(auditCzzdExactRationalSU8(identity, 1024).status, 'certified-exact-SU8');
  identity[0]![0]!.realNumerator = '-1';
  const bad = auditCzzdExactRationalSU8(identity, 1024);
  assert.equal(bad.certificate.exactGramIdentity, true);
  assert.equal(bad.certificate.determinantExactlyOne, false);
  const circuit = { template, maxTemplateReplayProducts: 20_000 },
    w = evaluateCzzdRationalizedTemplate(circuit);
  if (!w.certificate) throw new Error('missing circuit');
  const r = {
    circuit,
    exactTarget: w.certificate.matrix,
    precisionBits: 6,
    roundingBits: 10,
    maxRationalizedReplayProducts: 20_000,
  };
  assert.equal(certifyCzzdExactRationalTarget(r).status, 'strict-exact-target-error-admitted');
  assert.equal(
    certifyCzzdExactRationalTarget({ ...r, exactTarget: identity }).status,
    'exact-target-not-SU8',
  );
});

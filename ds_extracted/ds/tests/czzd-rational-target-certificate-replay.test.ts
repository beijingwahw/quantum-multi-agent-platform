import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template.js';
import { certifyCzzdRationalTarget } from '../src/research/czzd-rational-target-certificate.js';
import { verifyCzzdRationalTarget } from '../src/research/czzd-rational-target-certificate-replay.js';
import type { CzzdRationalTemplateRequest } from '../src/research/czzd-rational-template.js';
const p = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = p(1, 0),
  id3 = p(1, 0, 0),
  id4 = p(1, 0, 0, 0);
const template: CzzdRationalTemplateRequest = {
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
test('target-error replay checks adjacent root inequalities and rejects even an overly conservative forged root', () => {
  const circuit = { template, maxTemplateReplayProducts: 20_000 },
    w = evaluateCzzdRationalizedTemplate(circuit);
  if (!w.certificate) throw new Error('missing circuit');
  const r = {
    circuit,
    targetApproximation: w.certificate.matrix,
    externalTargetOperatorErrorUpper: { numerator: '0', denominator: '1' },
    precisionBits: 4,
    roundingBits: 8,
    maxRationalizedReplayProducts: 20_000,
  };
  const a = certifyCzzdRationalTarget(r);
  assert.equal(verifyCzzdRationalTarget(r, a).status, 'verified-rational-target-error-certificate');
  const f = structuredClone(a);
  if (!f.certificate) throw new Error('missing certificate');
  f.certificate.roundingGridNumerator = '1';
  assert.equal(verifyCzzdRationalTarget(r, f).status, 'proof-mismatch');
  assert.equal(
    verifyCzzdRationalTarget(
      { ...r, externalTargetOperatorErrorUpper: { numerator: '1', denominator: '16' } },
      a,
    ).status,
    'proof-mismatch',
  );
});

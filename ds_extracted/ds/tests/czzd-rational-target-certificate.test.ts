import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCzzdRationalizedTemplate } from '../src/research/czzd-rationalized-template.js';
import { certifyCzzdRationalTarget } from '../src/research/czzd-rational-target-certificate.js';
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
test('exact rational target error certificate uses upward square root and strict tolerance', () => {
  const circuit = { template, maxTemplateReplayProducts: 20_000 },
    p = evaluateCzzdRationalizedTemplate(circuit);
  if (!p.certificate) throw new Error('missing circuit');
  const target = p.certificate.matrix,
    r = {
      circuit,
      targetApproximation: target,
      externalTargetOperatorErrorUpper: { numerator: '0', denominator: '1' },
      precisionBits: 4,
      roundingBits: 8,
      maxRationalizedReplayProducts: 20_000,
    };
  const exact = certifyCzzdRationalTarget(r);
  assert.equal(exact.status, 'strict-target-error-admitted');
  assert.deepEqual(exact.certificate?.frobeniusSquared, { numerator: '0', denominator: '1' });
  assert.equal(
    certifyCzzdRationalTarget({
      ...r,
      externalTargetOperatorErrorUpper: { numerator: '1', denominator: '16' },
    }).status,
    'target-error-bound-not-admitted',
  );
  const altered = structuredClone(target);
  const x = altered[0]![0]!;
  altered[0]![0] = {
    realNumerator: (BigInt(x.realNumerator) * 10n + BigInt(x.denominator)).toString(),
    imaginaryNumerator: (BigInt(x.imaginaryNumerator) * 10n).toString(),
    denominator: (BigInt(x.denominator) * 10n).toString(),
  };
  const q = certifyCzzdRationalTarget({ ...r, targetApproximation: altered });
  assert.deepEqual(q.certificate?.frobeniusSquared, { numerator: '1', denominator: '100' });
  assert.deepEqual(q.certificate?.roundedFrobeniusUpper, { numerator: '13', denominator: '128' });
  assert.equal(q.status, 'target-error-bound-not-admitted');
  assert.equal(q.certificate?.externalTargetErrorIndependentlyEstablished, false);
});

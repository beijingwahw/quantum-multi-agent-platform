import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdProjectionSynthesisErrorPipeline } from '../src/research/czzd-projection-synthesis-error-pipeline.js';
import { verifyCzzdProjectionSynthesisErrorPipeline } from '../src/research/czzd-projection-synthesis-error-pipeline-replay.js';
import type { CzzdRationalTemplateRequest } from '../src/research/czzd-rational-template.js';
const p = (...n: number[]) => ({ numerators: n.map(String), denominator: '1' }),
  id2 = p(1, 0),
  id3 = p(1, 0, 0),
  id4 = p(1, 0, 0, 0),
  approximation = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? '1' : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  );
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
  maxRationalBits: 4096,
};
test('independent combined original-target error ledger rejects altered total', () => {
  const r = {
    projection: {
      projection: { approximation, fractionalGridBits: 8, maxRationalBits: 4096 },
      maxReferenceTransitions: 1_000_000,
      maxProjectionTransitions: 20_000,
      externalOriginalTargetOperatorErrorUpper: { numerator: '1', denominator: '16' },
      precisionBits: 4,
      roundingBits: 10,
    },
    circuit: { template, maxTemplateReplayProducts: 20_000 },
    synthesisPrecisionBits: 4,
    synthesisRoundingBits: 10,
    maxRationalizedReplayProducts: 20_000,
    overallPrecisionBits: 4,
  };
  const x = certifyCzzdProjectionSynthesisErrorPipeline(r);
  assert.equal(
    verifyCzzdProjectionSynthesisErrorPipeline(r, x).status,
    'verified-projection-synthesis-error-ledger',
  );
  const forged = structuredClone(x);
  if (!forged.certificate) throw new Error('missing ledger');
  forged.certificate.combinedConditionalOriginalTargetOperatorUpper = {
    numerator: '0',
    denominator: '1',
  };
  assert.equal(verifyCzzdProjectionSynthesisErrorPipeline(r, forged).status, 'proof-mismatch');
});

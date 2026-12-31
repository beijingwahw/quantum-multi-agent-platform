import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePatchNoiseDecoderTransfer,
  type PatchNoiseDecoderTransferRequest,
} from '../src/research/patch-noise-decoder-transfer.js';
import {
  comparePatchDecoderHeldOut as compare,
  type PatchDecoderHeldOutRequest,
} from '../src/research/patch-decoder-heldout-comparison.js';
const decoder: PatchNoiseDecoderTransferRequest = {
  fit: {
    contextId: 'logical',
    evidenceOrigin: 'synthetic',
    model: {
      detectorIds: ['d'],
      mechanisms: [
        { id: 'x', parameterId: 'p', detectorIds: ['d'] },
        { id: 'y', parameterId: 'q', detectorIds: ['d'] },
      ],
      patches: [{ id: 'A', detectorIds: ['d'] }],
      assumption: 'independent-below-half',
      maxWork: 100000,
      maxExactColumns: 8,
      maxIntegerBits: 4096,
    },
    parameterGrids: ['p', 'q'].map((parameterId) => ({
      parameterId,
      values: [1, 2].map((numerator) => ({ numerator, denominator: 10 })),
    })),
    training: {
      seriesId: 'train',
      observations: [
        {
          patchId: 'A',
          counts: [
            { word: '0', count: 74 },
            { word: '1', count: 26 },
          ],
        },
      ],
    },
    baseline: [
      { parameterId: 'p', value: { numerator: 2, denominator: 10 } },
      { parameterId: 'q', value: { numerator: 1, denominator: 10 } },
    ],
    maxGridPoints: 100,
    maxLikelihoodWork: 100000,
    maxLikelihoodIntegerBits: 4096,
  },
  logicalIds: ['L'],
  mechanismLogicalEffects: [
    { mechanismId: 'x', logicalIds: ['L'] },
    { mechanismId: 'y', logicalIds: [] },
  ],
  truth: [
    { parameterId: 'p', numerator: 2, denominator: 10 },
    { parameterId: 'q', numerator: 1, denominator: 10 },
  ],
  maxStates: 32,
  maxWork: 10000,
  maxIntegerBits: 4096,
};
const r: PatchDecoderHeldOutRequest = {
  decoder,
  transferDigest: evaluatePatchNoiseDecoderTransfer(decoder).contextDigest,
  executionId: 'paired',
  seriesId: 'joint-holdout',
  evidenceOrigin: 'synthetic',
  confidence: 0.95,
  maxExactDiscordant: 1000,
  outcomes: [
    { syndromeWord: '0', logicalWord: '0', count: 72 },
    { syndromeWord: '0', logicalWord: '1', count: 2 },
    { syndromeWord: '1', logicalWord: '0', count: 8 },
    { syndromeWord: '1', logicalWord: '1', count: 18 },
  ],
};
test('paired success comparison uses discordant logical outcomes not independent marginal rates', () => {
  const a = compare(r);
  assert.equal(a.totalShots, 100);
  assert.equal(a.fittedSuccess, 0.8);
  assert.equal(a.baselineSuccess, 0.9);
  assert.equal(a.fittedOnlyCorrect, 8);
  assert.equal(a.baselineOnlyCorrect, 18);
  assert.equal(a.pairedSuccessDifference, -0.1);
  const p = a.exactMcNemarP!;
  assert.ok(Number(p.numerator) / Number(p.denominator) > 0.05);
  assert.equal(a.hardwareAdvantageClaimAllowed, false);
  const many = compare({ ...r, outcomes: r.outcomes.map((x) => ({ ...x, count: 10 * x.count })) });
  const q = many.exactMcNemarP!;
  assert.ok(Number(q.numerator) / Number(q.denominator) < 0.05);
});
test('invalid logical readout stays in both denominators; training identity or stale decoder rejected', () => {
  const a = compare({
    ...r,
    outcomes: [...r.outcomes, { syndromeWord: '0', logicalWord: null, count: 5 }],
    maxExactDiscordant: 1,
  });
  assert.equal(a.totalShots, 105);
  assert.equal(a.invalidLogicalReadouts, 5);
  assert.equal(a.exactMcNemarP, null);
  assert.throws(() => compare({ ...r, seriesId: 'train' }), /Invalid matched/);
  assert.throws(() => compare({ ...r, transferDigest: 'other' }), /Invalid matched/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareDecoderMonarchHeldout as compare,
  type DecoderMonarchHeldoutRequest,
} from '../src/research/decoder-monarch-heldout.js';
const layer = {
  blockSize: 2,
  weights: [
    [1, 0],
    [0, 1],
  ],
  biases: [0, 0],
  accumulatorBits: 16,
  outputRightShift: 0,
  leakyRelu: false,
};
const arm = (id: string, w: number) => ({
  id,
  trainingSeriesIds: [id + '-train'],
  trainingEndEpochMs: 1,
  frozenEpochMs: 2,
  logicalZeroChannel: 0,
  logicalOneChannel: 1,
  model: {
    first: layer,
    permutation: [0, 1],
    second: {
      ...layer,
      weights: [
        [0, 0],
        [w, 0],
      ],
    },
  },
});
const r: DecoderMonarchHeldoutRequest = {
  contextId: 'heldout',
  seriesId: 'new',
  heldoutStartEpochMs: 3,
  evidenceOrigin: 'synthetic',
  assumption: 'declared-iid-matched-heldout',
  candidate: arm('candidate', 1),
  baseline: arm('baseline', -1),
  confidence: 0.95,
  maxExactDiscordant: 1000,
  maxWork: 1000,
  outcomes: [
    { features: [5, 0], truth: 1, count: 40 },
    { features: [-5, 0], truth: 0, count: 30 },
    { features: [0, 0], truth: 0, count: 10 },
    { features: [5, 0], truth: null, count: 3 },
    { features: [5, 0], truth: 0, count: 5 },
  ],
};
test('paired integer replay preserves invalid labels, abstentions and discordant outcomes', () => {
  const a = compare(r);
  assert.equal(a.statistics.totalShots, 88);
  assert.equal(a.candidateOnlyCorrect, 70);
  assert.equal(a.baselineOnlyCorrect, 5);
  assert.equal(a.neitherCorrect, 13);
  assert.equal(a.invalidLogicalReadouts, 3);
  assert.equal(a.candidateAbstentions, 10);
  assert.equal(a.uniqueFeatureVectors, 3);
  assert.equal(a.hardwareLatencyOrAdvantageProved, false);
  assert.ok(a.statistics.simultaneousDeclaredIidDifferenceInterval.lower > 0);
});
test('heldout chronology, reused training identity and bounded work fail closed', () => {
  assert.throws(() => compare({ ...r, heldoutStartEpochMs: 2 }), /chronology/);
  assert.throws(() => compare({ ...r, seriesId: r.candidate.trainingSeriesIds[0]! }), /chronology/);
  assert.throws(() => compare({ ...r, maxWork: 1 }), /work/);
});

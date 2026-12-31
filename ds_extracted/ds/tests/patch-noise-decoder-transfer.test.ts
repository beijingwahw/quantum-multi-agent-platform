import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePatchNoiseDecoderTransfer as evaluate,
  type PatchNoiseDecoderTransferRequest,
} from '../src/research/patch-noise-decoder-transfer.js';
const r: PatchNoiseDecoderTransferRequest = {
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
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('equal fitted syndrome likelihood can double exact logical MAP risk under declared truth', () => {
  const a = evaluate(r);
  assert.equal(a.fit.tiedMaximumCandidates, 2);
  assert.equal(a.fit.structuralIdentifiability.status, 'nonidentifiable');
  assert.deepEqual(
    a.fit.selected?.map((x) => x.probability),
    [p(1, 10), p(1, 5)],
  );
  assert.deepEqual(a.fittedDecoder.riskInterval, { lower: p(1, 5), upper: p(1, 5) });
  assert.deepEqual(a.truthMapDecoder.riskInterval, { lower: p(1, 10), upper: p(1, 10) });
  assert.deepEqual(a.baselineDecoder?.riskInterval, a.truthMapDecoder.riskInterval);
  assert.equal(a.empiricalLogicalImprovementProved, false);
});
test('logical effect population and bounded exact states are admitted before decoding', () => {
  assert.throws(
    () => evaluate({ ...r, mechanismLogicalEffects: r.mechanismLogicalEffects.slice(0, 1) }),
    /context/,
  );
  assert.throws(() => evaluate({ ...r, maxStates: 1 }), /context/);
});

test('binary conditional minimax across exact tied likelihood models uses a fair coin on ambiguous syndrome', () => {
  const a = evaluate(r),
    b = a.tiedModelRobustDecoder;
  assert.equal(b.status, 'binary-conditional-minimax');
  if (b.status !== 'binary-conditional-minimax') throw new Error('missing robust decoder');
  assert.deepEqual(b.riskInterval, { lower: p(3, 20), upper: p(3, 20) });
  assert.deepEqual(b.decisions.find((x) => x.syndrome === 1)?.chooseOneProbability, p(1, 2));
  assert.deepEqual(b.decisions.find((x) => x.syndrome === 1)?.worstConditionalSuccess, p(1, 2));
  assert.equal(b.globalMinimaxProved, false);
  const capped = evaluate({ ...r, fit: { ...r.fit, maxTiedWitnesses: 1 } });
  assert.equal(capped.tiedModelRobustDecoder.status, 'unavailable');
});

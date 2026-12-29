import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitPatchNoiseGridLikelihood as fit,
  type PatchNoiseGridLikelihoodRequest,
} from '../src/research/patch-noise-grid-likelihood.js';
const model = {
  detectorIds: ['d'],
  mechanisms: [{ id: 'x', parameterId: 'p', detectorIds: ['d'] }],
  patches: [{ id: 'A', detectorIds: ['d'] }],
  assumption: 'independent-below-half' as const,
  maxWork: 100000,
  maxExactColumns: 8,
  maxIntegerBits: 4096,
};
const r: PatchNoiseGridLikelihoodRequest = {
  contextId: 'likelihood',
  evidenceOrigin: 'synthetic',
  model,
  parameterGrids: [
    { parameterId: 'p', values: [0, 1, 2, 3].map((numerator) => ({ numerator, denominator: 10 })) },
  ],
  training: {
    seriesId: 'train',
    observations: [
      {
        patchId: 'A',
        counts: [
          { word: '0', count: 8 },
          { word: '1', count: 2 },
        ],
      },
    ],
  },
  heldOut: {
    seriesId: 'holdout',
    observations: [
      {
        patchId: 'A',
        counts: [
          { word: '0', count: 8 },
          { word: '1', count: 2 },
        ],
      },
    ],
  },
  baseline: [{ parameterId: 'p', value: { numerator: 1, denominator: 10 } }],
  maxGridPoints: 100,
  maxLikelihoodWork: 100000,
  maxLikelihoodIntegerBits: 4096,
};
test('exact fixed grid likelihood selects empirical one-detector rate before held-out comparison', () => {
  const a = fit(r);
  assert.deepEqual(a.selected, [
    { parameterId: 'p', probability: { numerator: '1', denominator: '5' } },
  ]);
  assert.equal(a.heldOutComparison, 'higher');
  assert.equal(a.continuousMaximumProved, false);
  const h = fit({
    ...r,
    heldOut: {
      seriesId: 'holdout',
      observations: [
        {
          patchId: 'A',
          counts: [
            { word: '0', count: 9 },
            { word: '1', count: 1 },
          ],
        },
      ],
    },
  });
  assert.deepEqual(h.selected, a.selected);
  assert.equal(h.heldOutComparison, 'lower');
});
test('tied mechanisms combine as exact XOR convolution rather than independent detector bits', () => {
  const a = fit({
    ...r,
    model: {
      ...model,
      mechanisms: [...model.mechanisms, { id: 'y', parameterId: 'p', detectorIds: ['d'] }],
    },
    training: {
      seriesId: 'train',
      observations: [
        {
          patchId: 'A',
          counts: [
            { word: '0', count: 82 },
            { word: '1', count: 18 },
          ],
        },
      ],
    },
  });
  assert.deepEqual(a.selected, [
    { parameterId: 'p', probability: { numerator: '1', denominator: '10' } },
  ]);
  assert.throws(() => fit({ ...r, heldOut: { ...r.heldOut!, seriesId: 'train' } }), /overlap/);
  assert.throws(() => fit({ ...r, maxLikelihoodWork: 1 }), /work/);
});
test('identically impossible grid withholds fitted witness', () => {
  const a = fit({
    ...r,
    parameterGrids: [{ parameterId: 'p', values: [{ numerator: 0, denominator: 1 }] }],
  });
  assert.equal(a.status, 'all-grid-models-impossible');
  assert.equal(a.selected, null);
});

test('tied maxima population is explicit and a witness cap cannot claim completeness', () => {
  const { baseline: _, ...base } = r;
  const q: PatchNoiseGridLikelihoodRequest = {
    ...base,
    model: {
      ...model,
      mechanisms: [...model.mechanisms, { id: 'y', parameterId: 'q', detectorIds: ['d'] }],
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
  };
  const a = fit(q);
  assert.equal(a.tiedMaximumCandidates, 2);
  assert.equal(a.tiedWitnesses.length, 2);
  assert.equal(a.tiedWitnessesComplete, true);
  const b = fit({ ...q, maxTiedWitnesses: 1 });
  assert.equal(b.tiedMaximumCandidates, 2);
  assert.equal(b.tiedWitnesses.length, 1);
  assert.equal(b.tiedWitnessesComplete, false);
});

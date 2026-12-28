import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateMergedLossForest } from '../src/research/merged-loss-forest.js';
import {
  evaluateExactLossSyndrome,
  type ExactLossSyndromeRequest,
} from '../src/research/exact-loss-syndrome.js';
const p = (numerator: string, denominator: string) => ({ numerator, denominator });
const fixture: ExactLossSyndromeRequest = {
  contextId: 'dem',
  sourceDemDigest: 'source',
  independenceModel: 'declared-independent-background-and-flags',
  detectorIds: ['d'],
  logicalIds: ['a', 'b'],
  mechanisms: [
    { id: 'a', detectorIds: ['d'], logicalIds: ['a'], background: p('1', '10') },
    { id: 'b', detectorIds: [], logicalIds: ['b'], background: p('1', '5') },
  ],
  flags: [
    {
      contextId: 'dem',
      flagId: 'atom',
      classes: [
        { id: 'A', mechanisms: ['a'], exactProbability: p('1', '2') },
        { id: 'B', mechanisms: ['b'], exactProbability: p('1', '2') },
      ],
    },
  ],
  observedDetectors: ['d'],
  maxStates: 128,
  maxWork: 10000,
  maxRationalBits: 64,
};
test('compiled merged forest agrees with exact syndrome oracle on individual mechanism marginals', () => {
  const r = evaluateMergedLossForest(fixture, 10000),
    exact = evaluateExactLossSyndrome(fixture);
  assert.equal(r.tree.status, 'conditioned');
  for (let i = 0; i < 2; i++) {
    const expected = exact
      .logicalPosteriors!.filter((x) => x.word[i] === '1')
      .reduce((s, x) => s + Number(x.probability.numerator) / Number(x.probability.denominator), 0);
    assert.ok(Math.abs(r.mergedMarginals![i]!.probabilityOne - expected) < 1e-13);
  }
  const cyclic = evaluateMergedLossForest(
    { ...fixture, flags: [...fixture.flags, { ...fixture.flags[0]!, flagId: 'other' }] },
    10000,
  );
  assert.equal(cyclic.tree.status, 'cyclic-unsupported');
  assert.equal(cyclic.mergedMarginals, null);
  assert.throws(
    () => evaluateMergedLossForest({ ...fixture, sourceDemDigest: '' }, 10000),
    /declaration/,
  );
});

test('empty detector contradiction and independent mechanism evidence agree with the exact oracle', () => {
  const withoutFlag = {
    ...fixture,
    flags: [],
    mechanisms: [fixture.mechanisms[0]!, { ...fixture.mechanisms[1]!, detectorIds: ['d'] }],
  };
  const r = evaluateMergedLossForest(withoutFlag, 10000),
    exact = evaluateExactLossSyndrome(withoutFlag);
  assert.equal(r.tree.status, 'conditioned');
  r.mergedMarginals!.forEach((m, i) => {
    const expected = exact
      .logicalPosteriors!.filter((x) => x.word[i] === '1')
      .reduce(
        (sum, x) => sum + Number(x.probability.numerator) / Number(x.probability.denominator),
        0,
      );
    assert.ok(Math.abs(m.probabilityOne - expected) < 1e-13);
  });
  const empty = { ...fixture, flags: [], mechanisms: [] };
  assert.equal(evaluateMergedLossForest(empty, 10000).tree.status, 'inconsistent-evidence');
});

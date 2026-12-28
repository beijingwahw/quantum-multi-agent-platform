import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeJointErasurePauliChannel,
  type JointErasurePauliRequest,
} from '../src/research/joint-erasure-pauli-channel.js';
const p = (numerator: string, denominator: string) => ({ numerator, denominator });
const fixture: JointErasurePauliRequest = {
  contextId: 'native-joint-model',
  sites: ['a', 'b'],
  screenedSites: [],
  parityObservable: [
    { site: 'a', axis: 'X' },
    { site: 'b', axis: 'X' },
  ],
  maxRationalBits: 64,
  outcomes: [
    { id: 'clean', numerator: 7, denominator: 10, erasedSites: [], pauliErrors: [] },
    {
      id: 'pair',
      numerator: 1,
      denominator: 10,
      erasedSites: [],
      pauliErrors: [
        { site: 'a', axis: 'Z' },
        { site: 'b', axis: 'Z' },
      ],
    },
    {
      id: 'single',
      numerator: 1,
      denominator: 10,
      erasedSites: [],
      pauliErrors: [{ site: 'a', axis: 'Z' }],
    },
    { id: 'erased', numerator: 1, denominator: 10, erasedSites: ['a', 'b'], pauliErrors: [] },
  ],
};

test('retains correlated two-site phase cancellation rather than multiplying marginal probabilities', () => {
  const result = analyzeJointErasurePauliChannel(fixture);
  assert.deepEqual(result.anyFault, p('3', '10'));
  assert.deepEqual(result.multiSitePauli, p('1', '10'));
  assert.deepEqual(result.multiSiteErasure, p('1', '10'));
  assert.deepEqual(result.acceptedFlaggedParity, p('1', '10'));
  assert.deepEqual(result.acceptedUnflaggedFlip, p('1', '10'));
  assert.deepEqual(result.acceptedUnflaggedParity, p('9', '10'));
  assert.deepEqual(result.flipConditionalOnAcceptedUnflagged, p('1', '9'));
  const screened = analyzeJointErasurePauliChannel({ ...fixture, screenedSites: ['a', 'b'] });
  assert.deepEqual(screened.screeningAcceptance, p('9', '10'));
  assert.deepEqual(screened.acceptedFlaggedParity, p('0', '1'));
  assert.deepEqual(screened.flipConditionalOnAcceptedUnflagged, p('1', '9'));
  assert.deepEqual(
    analyzeJointErasurePauliChannel({ ...fixture, outcomes: [...fixture.outcomes].reverse() }),
    result,
  );
});

test('tracks co-occurring erasure and surviving fault, and explicitly reports undefined conditional parity', () => {
  const q: JointErasurePauliRequest = {
    ...fixture,
    outcomes: [
      {
        id: 'only',
        numerator: 1,
        denominator: 1,
        erasedSites: ['a'],
        pauliErrors: [{ site: 'b', axis: 'Z' }],
      },
    ],
  };
  const result = analyzeJointErasurePauliChannel(q);
  assert.deepEqual(result.jointErasureAndPauli, p('1', '1'));
  assert.deepEqual(result.acceptedUnflaggedParity, p('0', '1'));
  assert.equal(result.flipConditionalOnAcceptedUnflagged, null);
  const screened = analyzeJointErasurePauliChannel({ ...q, screenedSites: ['a'] });
  assert.deepEqual(screened.screeningAcceptance, p('0', '1'));
  assert.equal(screened.flipConditionalOnAcceptedUnflagged, null);
});

test('rejects non-normalized joint outcomes, wrong support and inconsistent faults', () => {
  assert.throws(
    () => analyzeJointErasurePauliChannel({ ...fixture, outcomes: fixture.outcomes.slice(0, 3) }),
    /sum exactly/,
  );
  assert.throws(
    () =>
      analyzeJointErasurePauliChannel({
        ...fixture,
        outcomes: [
          {
            id: 'bad',
            numerator: 1,
            denominator: 1,
            erasedSites: ['a'],
            pauliErrors: [{ site: 'a', axis: 'X' }],
          },
        ],
      }),
    /surviving site/,
  );
  assert.throws(
    () => analyzeJointErasurePauliChannel({ ...fixture, screenedSites: ['not-declared'] }),
    /screened site/,
  );
  assert.throws(
    () =>
      analyzeJointErasurePauliChannel({
        ...fixture,
        parityObservable: [
          { site: 'a', axis: 'Z' },
          { site: 'a', axis: 'X' },
        ],
      }),
    /observable Pauli/,
  );
  assert.throws(
    () => analyzeJointErasurePauliChannel({ ...fixture, maxRationalBits: 2 }),
    /bit budget/,
  );
});

test('equal one-site marginals do not identify joint faults or detection parity', () => {
  const make = (weights: readonly number[]) =>
    analyzeJointErasurePauliChannel({
      ...fixture,
      outcomes: weights.map((numerator, i) => ({
        id: String(i),
        numerator,
        denominator: 10000,
        erasedSites: [],
        pauliErrors: ['a', 'b']
          .filter((_, bit) => i & (1 << bit))
          .map((site) => ({ site, axis: 'Z' as const })),
      })),
    });
  const independent = make([9801, 99, 99, 1]);
  const shared = make([9900, 0, 0, 100]);
  const exclusive = make([9800, 100, 100, 0]);
  assert.deepEqual(independent.siteMarginals, shared.siteMarginals);
  assert.deepEqual(shared.siteMarginals, exclusive.siteMarginals);
  assert.deepEqual(
    independent.siteMarginals.map((m) => m.Z),
    [p('1', '100'), p('1', '100')],
  );
  assert.deepEqual(
    [independent, shared, exclusive].map((m) => m.multiSitePauli),
    [p('1', '10000'), p('1', '100'), p('0', '1')],
  );
  assert.deepEqual(
    [independent, shared, exclusive].map((m) => m.acceptedUnflaggedFlip),
    [p('99', '5000'), p('0', '1'), p('1', '50')],
  );
  assert.equal(new Set([independent, shared, exclusive].map((m) => m.channelDigest)).size, 3);
  const original = analyzeJointErasurePauliChannel(fixture);
  assert.equal(
    original.channelDigest,
    analyzeJointErasurePauliChannel({
      ...fixture,
      screenedSites: ['a'],
      sites: ['b', 'a'],
      outcomes: fixture.outcomes
        .map((o) => ({
          ...o,
          erasedSites: [...o.erasedSites].reverse(),
          pauliErrors: [...o.pauliErrors].reverse(),
        }))
        .reverse(),
    }).channelDigest,
  );
  assert.notEqual(
    original.channelDigest,
    analyzeJointErasurePauliChannel({ ...fixture, contextId: 'other' }).channelDigest,
  );
  assert.deepEqual(original.siteMarginals[0], {
    site: 'a',
    erased: p('1', '10'),
    X: p('0', '1'),
    Y: p('0', '1'),
    Z: p('1', '5'),
    clean: p('7', '10'),
  });
});

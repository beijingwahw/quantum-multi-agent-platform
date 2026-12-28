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

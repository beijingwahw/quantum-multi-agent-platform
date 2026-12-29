import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composeDetectorModel,
  type ComposedDetectorModelRequest,
} from '../src/research/composed-detector-model.js';
import {
  freezePredecodeBranchPolicy,
  evaluatePredecodeHeldoutBranches,
  type PredecodeHeldoutBranchRequest,
} from '../src/research/predecode-heldout-branches.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';

const model: ComposedDetectorModelRequest = {
  contextId: 'ctx',
  independenceModel: 'declared-independent-bernoulli-faults',
  expectedComponents: [{ id: 'm', digest: 'v1' }],
  components: [
    {
      id: 'm',
      digest: 'v1',
      contextId: 'ctx',
      fragments: [
        { faultId: 'fa', detectorIds: ['a'], logicalIds: ['L'] },
        { faultId: 'fb', detectorIds: ['b'], logicalIds: ['R'] },
      ],
    },
  ],
  declaredDetectors: ['a', 'b'],
  declaredLogicalObservables: ['L', 'R'],
  faults: [
    { id: 'fa', numerator: 1, denominator: 5 },
    { id: 'fb', numerator: 1, denominator: 7 },
  ],
  maxFragments: 10,
  maxRationalBits: 512,
};
const c = composeDetectorModel(model);
const bank: PredecodeHeldoutBranchRequest['policy'] = {
  model,
  modelDigest: c.modelDigest,
  policyId: 'frozen',
  trainingSeriesIds: ['train'],
  trainingEndEpochMs: 5,
  frozenEpochMs: 7,
  maxRepairFlips: 1,
  maxRepairCandidates: 4,
  allowSyndromeOnlyCommit: false,
  rows: [
    {
      syndromeWord: '10',
      posteriors: c.mechanisms.map((m) => (m.detectorIds.includes('a') ? 0.9 : 0.1)),
      eligibleRepairIndices: [0, 1],
    },
  ],
};
const fixture: PredecodeHeldoutBranchRequest = {
  policy: bank,
  expectedPolicyDigest: freezePredecodeBranchPolicy(bank).policyDigest,
  baselineId: 'pure',
  guidedBackendId: 'guided',
  heldoutSeriesId: 'holdout',
  heldoutStartEpochMs: 8,
  evidenceOrigin: 'synthetic',
  assumption: 'declared-iid-matched-frozen-routing',
  expectedShots: 200,
  confidence: 0.95,
  maxExactDiscordant: 1000,
  outcomes: [
    {
      syndromeWord: '10',
      trueLogicalWord: '10',
      pureBackendWord: '10',
      guidedBackendWord: null,
      count: 60,
    },
    {
      syndromeWord: '10',
      trueLogicalWord: '10',
      pureBackendWord: '00',
      guidedBackendWord: null,
      count: 20,
    },
    {
      syndromeWord: '10',
      trueLogicalWord: '00',
      pureBackendWord: '00',
      guidedBackendWord: null,
      count: 10,
    },
    {
      syndromeWord: '10',
      trueLogicalWord: null,
      pureBackendWord: '10',
      guidedBackendWord: null,
      count: 10,
    },
    {
      syndromeWord: '01',
      trueLogicalWord: '01',
      pureBackendWord: '01',
      guidedBackendWord: '01',
      count: 30,
    },
    {
      syndromeWord: '01',
      trueLogicalWord: '01',
      pureBackendWord: '00',
      guidedBackendWord: '01',
      count: 50,
    },
    {
      syndromeWord: '01',
      trueLogicalWord: '01',
      pureBackendWord: '01',
      guidedBackendWord: null,
      count: 10,
    },
    {
      syndromeWord: '01',
      trueLogicalWord: '01',
      pureBackendWord: null,
      guidedBackendWord: null,
      count: 10,
    },
  ],
};

test('complete matched commit/defer populations isolate the two contributions and actual avoided calls', () => {
  const r = evaluatePredecodeHeldoutBranches(fixture);
  assert.equal(r.totalShots, 200);
  assert.equal(r.pureBackendCalls, 200);
  assert.equal(r.guidedBackendCalls, 100);
  assert.equal(r.backendCallsAvoided, 100);
  assert.deepEqual(r.committed.counts, {
    bothCorrect: 60,
    neitherCorrect: 10,
    candidateOnlyCorrect: 20,
    baselineOnlyCorrect: 10,
    invalid: 10,
    shots: 100,
  });
  assert.deepEqual(r.deferred.counts, {
    bothCorrect: 30,
    neitherCorrect: 10,
    candidateOnlyCorrect: 50,
    baselineOnlyCorrect: 10,
    invalid: 0,
    shots: 100,
  });
  assert.deepEqual(r.overall.statistics?.exactPairedSuccessDifference, {
    numerator: '1',
    denominator: '4',
  });
  assert.equal(r.overall.statistics?.candidateSuccess, 0.8);
  assert.equal(r.overall.statistics?.baselineSuccess, 0.55);
  assert.equal(r.measuredLatencyImprovementCertified, false);
  const T = 1n << 1074n;
  assert.ok(
    3n * (T - exactBinary64Units(r.perIntervalConfidence)) <=
      T - exactBinary64Units(r.jointDeclaredIidConfidence),
  );
});

test('matched denominator, frozen chronology, training leakage, cohort truth and route consistency are hard gates', () => {
  assert.throws(
    () => evaluatePredecodeHeldoutBranches({ ...fixture, expectedShots: 201 }),
    /Incomplete/,
  );
  assert.throws(
    () => evaluatePredecodeHeldoutBranches({ ...fixture, heldoutSeriesId: 'train' }),
    /context/,
  );
  assert.throws(
    () => evaluatePredecodeHeldoutBranches({ ...fixture, heldoutStartEpochMs: 7 }),
    /context/,
  );
  assert.throws(
    () => evaluatePredecodeHeldoutBranches({ ...fixture, expectedPolicyDigest: 'fake' }),
    /context/,
  );
  assert.throws(
    () =>
      evaluatePredecodeHeldoutBranches({
        ...fixture,
        outcomes: [...fixture.outcomes, fixture.outcomes[0]!],
        expectedShots: 260,
      }),
    /Duplicate/,
  );
  assert.throws(
    () =>
      evaluatePredecodeHeldoutBranches({
        ...fixture,
        outcomes: [{ ...fixture.outcomes[0]!, guidedBackendWord: '00' }],
        expectedShots: 60,
      }),
    /Committed shot/,
  );
  assert.throws(
    () => evaluatePredecodeHeldoutBranches({ ...fixture, confidence: 1 - Number.EPSILON / 2 }),
    /representable/,
  );
});
test('absence of one branch is unobserved rather than fabricated perfect accuracy', () => {
  const x = evaluatePredecodeHeldoutBranches({
    ...fixture,
    outcomes: [fixture.outcomes[0]!],
    expectedShots: 60,
  });
  assert.equal(x.guidedBackendCalls, 0);
  assert.equal(x.deferred.statistics, null);
  assert.equal(x.committed.statistics?.candidateSuccess, 1);
});
test('route identity is canonical by bank ordering and changes if a frozen posterior changes', () => {
  const other = {
    syndromeWord: '01',
    posteriors: c.mechanisms.map((m) => (m.detectorIds.includes('b') ? 0.9 : 0.1)),
    eligibleRepairIndices: [1, 0],
  };
  const a = freezePredecodeBranchPolicy({ ...bank, rows: [...bank.rows, other] });
  const b = freezePredecodeBranchPolicy({ ...bank, rows: [other, ...bank.rows] });
  assert.equal(a.policyDigest, b.policyDigest);
  const changed = freezePredecodeBranchPolicy({
    ...bank,
    rows: [{ ...bank.rows[0]!, posteriors: [0.1, 0.1] }, other],
  });
  assert.notEqual(changed.policyDigest, a.policyDigest);
});

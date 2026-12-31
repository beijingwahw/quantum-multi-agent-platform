import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateObservableErrorBudget,
  estimateBoundedObservable,
  selectObservableResourcePlan,
  type ObservableErrorProfile,
} from '../src/research/observable-error-budget.js';

const profile: ObservableErrorProfile = {
  contextId: 'program/input/observable',
  observableMin: -1,
  observableMax: 1,
  requiredStageIds: ['synthesis', 'logical-faults'],
  contributions: [
    {
      stageId: 'synthesis',
      contextId: 'program/input/observable',
      kind: 'unitary-operator-norm',
      bound: 0.01,
      evidence: 'certified',
    },
    {
      stageId: 'logical-faults',
      contextId: 'program/input/observable',
      kind: 'fault-probability',
      bound: 0.02,
      evidence: 'certified',
    },
  ],
  shots: 2000,
  samplingConfidence: 0.95,
};
const budget = { maxAbsoluteError: 0.15, minConfidence: 0.95 };

test('composes task-specific systematic and sampling bounds with a shot plan', () => {
  const result = evaluateObservableErrorBudget(profile, budget);
  assert.equal(result.eligible, true);
  assert.ok(Math.abs(result.systematicUpperBound - 0.06) < 1e-12);
  assert.equal(result.minimumShotsForRemainingBudget, 911);
  const under = evaluateObservableErrorBudget({ ...profile, shots: 910 }, budget);
  assert.equal(under.eligible, false);
  assert.deepEqual(under.reasons, ['absolute-error-budget']);
  assert.equal(evaluateObservableErrorBudget({ ...profile, shots: 911 }, budget).eligible, true);
});

test('does not conflate independent stages or missing and estimated evidence', () => {
  const first = profile.contributions[0]!;
  const second = profile.contributions[1]!;
  const result = evaluateObservableErrorBudget(
    { ...profile, contributions: [{ ...first, contextId: 'wrong', evidence: 'estimate' }] },
    budget,
  );
  assert.deepEqual(result.reasons, ['context-mismatch', 'uncertified-stage', 'missing-stage']);
  assert.equal(result.minimumShotsForRemainingBudget, null);
  const confidence = evaluateObservableErrorBudget(
    {
      ...profile,
      contributions: [{ ...first, evidence: 'confidence-bound', confidence: 0.97 }, second],
    },
    budget,
  );
  assert.equal(confidence.eligible, false);
  assert.ok(confidence.reasons.includes('confidence-budget'));
  assert.ok(Math.abs(confidence.combinedConfidenceLowerBound - 0.92) < 1e-12);
});

test('bounds total variation at the observable and rejects invalid probability domains', () => {
  const contribution = {
    ...profile.contributions[0]!,
    kind: 'total-variation' as const,
    bound: 0.2,
  };
  const p = { ...profile, requiredStageIds: ['synthesis'], contributions: [contribution] };
  assert.ok(Math.abs(evaluateObservableErrorBudget(p, budget).systematicUpperBound - 0.4) < 1e-12);
  assert.throws(
    () =>
      evaluateObservableErrorBudget(
        { ...p, contributions: [{ ...contribution, bound: 1.01 }] },
        budget,
      ),
    /Probability or TV/,
  );
  assert.throws(
    () => evaluateObservableErrorBudget({ ...p, shots: 0 }, budget),
    /Invalid observable/,
  );
  assert.throws(
    () =>
      evaluateObservableErrorBudget({ ...p, requiredStageIds: ['synthesis', 'synthesis'] }, budget),
    /unique declared/,
  );
  const constant = evaluateObservableErrorBudget(
    { ...p, observableMin: 3, observableMax: 3 },
    { maxAbsoluteError: 0, minConfidence: 0.95 },
  );
  assert.equal(constant.eligible, true);
  assert.equal(constant.minimumShotsForRemainingBudget, 1);
});

test('ranks feasible shot/space-time tradeoffs exactly without accepting other contexts', () => {
  const [synthesis, faults] = profile.contributions;
  const cheapShots = {
    ...profile,
    shots: 500,
    contributions: [
      { ...synthesis!, bound: 0.002 },
      { ...faults!, bound: 0.008 },
    ],
  };
  const result = selectObservableResourcePlan(
    [
      { id: 'cheap-per-shot', profile, physicalQubits: 100, cyclesPerShot: 100 },
      { id: 'cheap-total', profile: cheapShots, physicalQubits: 150, cyclesPerShot: 100 },
      {
        id: 'wrong-context',
        profile: {
          ...cheapShots,
          contextId: 'other',
          contributions: cheapShots.contributions.map((c) => ({ ...c, contextId: 'other' })),
        },
        physicalQubits: 1,
        cyclesPerShot: 1,
      },
    ],
    budget,
  );
  assert.equal(result.selectedId, 'cheap-total');
  assert.equal(result.findings[0]?.spaceTimeVolume, '20000000');
  assert.equal(result.findings[1]?.spaceTimeVolume, '7500000');
  assert.equal(result.findings[2]?.eligible, false);
  assert.deepEqual(result.findings[2]?.reasons, ['incomparable-plan']);
  const max = Number.MAX_SAFE_INTEGER;
  const large = selectObservableResourcePlan(
    [{ id: 'large', profile, physicalQubits: max, cyclesPerShot: max }],
    budget,
  );
  assert.equal(
    large.findings[0]?.spaceTimeVolume,
    (BigInt(max) * BigInt(max) * BigInt(profile.shots)).toString(),
  );
});

const reconstruction = {
  stageId: 'signed-reconstruction',
  contextId: profile.contextId,
  kind: 'absolute-observable' as const,
  evidence: 'certified' as const,
  bound: 0,
};
const signedProfile: ObservableErrorProfile = {
  ...profile,
  requiredStageIds: [...profile.requiredStageIds, reconstruction.stageId],
  contributions: [...profile.contributions, reconstruction],
  signedSampling: {
    contextId: profile.contextId,
    maxAbsoluteWeight: 10,
    reconstructionStageId: reconstruction.stageId,
  },
};

test('charges the squared signed-weight sampling overhead, not the physical observable range', () => {
  // Example: draw from coefficients 5.5 and -4.5 proportional to their magnitudes.
  // With f(z)=1 on both branches, the outcomes are +10 and -10, and E[Y]=1.
  // The expectation lies in [-1,1], yet individual samples do not.
  assert.ok(Math.abs((5.5 / 10) * 10 + (4.5 / 10) * -10 - 1) < 1e-12);
  const signed = evaluateObservableErrorBudget(signedProfile, budget);
  assert.equal(signed.samplingOutcomeRange, 20);
  assert.equal(signed.eligible, false);
  const direct = evaluateObservableErrorBudget(profile, budget);
  assert.equal(direct.samplingOutcomeRange, 2);
  assert.ok(Math.abs(signed.samplingUpperBound / direct.samplingUpperBound - 10) < 1e-12);
  const expected = Math.ceil((2 * 10 ** 2 * Math.log(2 / 0.05)) / 0.09 ** 2);
  assert.equal(signed.minimumShotsForRemainingBudget, expected);
  assert.equal(
    evaluateObservableErrorBudget({ ...signedProfile, shots: expected - 1 }, budget).eligible,
    false,
  );
  assert.equal(
    evaluateObservableErrorBudget({ ...signedProfile, shots: expected }, budget).eligible,
    true,
  );
});

test('requires matched reconstruction evidence and rejects invalid signed envelopes', () => {
  const sampling = signedProfile.signedSampling!;
  const wrongContext = evaluateObservableErrorBudget(
    { ...signedProfile, signedSampling: { ...sampling, contextId: 'other' } },
    budget,
  );
  assert.ok(wrongContext.reasons.includes('sampling-context-mismatch'));
  assert.equal(wrongContext.minimumShotsForRemainingBudget, null);
  const missing = evaluateObservableErrorBudget(
    { ...signedProfile, contributions: profile.contributions },
    budget,
  );
  assert.ok(missing.reasons.includes('missing-reconstruction-bound'));
  assert.equal(missing.minimumShotsForRemainingBudget, null);
  const wrongKind = evaluateObservableErrorBudget(
    {
      ...signedProfile,
      contributions: [...profile.contributions, { ...reconstruction, kind: 'total-variation' }],
    },
    budget,
  );
  assert.ok(wrongKind.reasons.includes('missing-reconstruction-bound'));
  assert.equal(wrongKind.minimumShotsForRemainingBudget, null);
  for (const maxAbsoluteWeight of [0.5, NaN, Infinity, Number.MAX_VALUE]) {
    assert.throws(
      () =>
        evaluateObservableErrorBudget(
          { ...signedProfile, signedSampling: { ...sampling, maxAbsoluteWeight } },
          budget,
        ),
      /[Ss]igned sampling/,
    );
  }
  const undeclared = evaluateObservableErrorBudget(
    { ...signedProfile, requiredStageIds: profile.requiredStageIds },
    budget,
  );
  assert.ok(undeclared.reasons.includes('missing-reconstruction-bound'));
  assert.equal(undeclared.minimumShotsForRemainingBudget, null);
});

test('rejects narrow plans whose apparent resource saving ignores signed sampling cost', () => {
  const direct = {
    ...profile,
    requiredStageIds: signedProfile.requiredStageIds,
    contributions: signedProfile.contributions,
  };
  const decision = selectObservableResourcePlan(
    [
      { id: 'wide', profile: direct, physicalQubits: 100, cyclesPerShot: 10 },
      { id: 'narrow-insufficient', profile: signedProfile, physicalQubits: 10, cyclesPerShot: 10 },
      {
        id: 'narrow-adequate',
        profile: { ...signedProfile, shots: 100_000 },
        physicalQubits: 10,
        cyclesPerShot: 10,
      },
    ],
    budget,
  );
  assert.equal(decision.selectedId, 'wide');
  assert.equal(decision.findings[1]?.eligible, false);
  assert.equal(decision.findings[2]?.eligible, true);
  assert.ok(
    BigInt(decision.findings[2].spaceTimeVolume) > BigInt(decision.findings[0]!.spaceTimeVolume),
  );
  const clipped = evaluateObservableErrorBudget(
    { ...signedProfile, shots: 1 },
    { maxAbsoluteError: 2, minConfidence: 0.95 },
  );
  assert.equal(clipped.totalUpperBound, 2);
  assert.equal(clipped.minimumShotsForRemainingBudget, 1);
});

test('computes the signed mean and clips the actual returned estimate while auditing sample evidence', () => {
  const p = { ...signedProfile, shots: 4 };
  const mild = { maxAbsoluteError: 2, minConfidence: 0.95 };
  const samples = [10, 10, 10, -10].map((signedWeight) => ({ observableValue: 1, signedWeight }));
  const output = estimateBoundedObservable(p, mild, samples);
  assert.ok(Math.abs(output.rawMean - 5) < 1e-12);
  assert.equal(output.estimate, 1);
  assert.equal(output.sampleCount, p.shots);
  assert.equal(output.decision.eligible, true);
  const impossible = [...samples.slice(0, 3), { observableValue: 0, signedWeight: 11 }];
  assert.throws(() => estimateBoundedObservable(p, mild, impossible), /weight envelope/);
  assert.throws(() => estimateBoundedObservable(p, mild, samples.slice(0, 3)), /fixed shots/);
  assert.throws(() => estimateBoundedObservable(p, mild, Array(4)), /interval/);
  assert.throws(
    () => estimateBoundedObservable(p, mild, [...samples.slice(0, 3), { observableValue: 0 }]),
    /weight envelope/,
  );
  assert.throws(
    () => estimateBoundedObservable({ ...profile, shots: 4 }, mild, samples),
    /Direct sampling/,
  );
  const direct = estimateBoundedObservable(
    { ...profile, shots: 4 },
    mild,
    [1, -1, 0.5, -0.5].map((observableValue) => ({ observableValue })),
  );
  assert.ok(Math.abs(direct.estimate) < 1e-12);
});

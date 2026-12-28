import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateObservableErrorBudget,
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

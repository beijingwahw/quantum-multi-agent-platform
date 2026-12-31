import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateQecAbortHeldoutEvidence as evaluate,
  type QecAbortHeldoutEvidenceRequest,
} from '../src/research/qec-abort-heldout-evidence.js';
const r: QecAbortHeldoutEvidenceRequest = {
  assumption: 'declared-iid-complete-heldout-shots',
  confidenceFailureNumerator: 1,
  confidenceFailureDenominator: 20,
  reference: {
    contextId: 'abort',
    modelId: 'synthetic',
    trainingCohortId: 'train',
    heldoutCohortId: 'hold',
    evidenceOrigin: 'synthetic',
    assumption: 'complete-fixed-depth-syndrome-counterfactuals',
    trainingEndEpochMs: 1,
    policyFrozenEpochMs: 2,
    heldoutStartEpochMs: 3,
    setupTicks: 1,
    measurementTicks: [1, 10],
    decodeTicks: 5,
    maxIterations: 100,
    maxWork: 100000,
    training: [
      { syndromePath: ['good', 's'], correct: 60, wrong: 0 },
      { syndromePath: ['bad', 's'], correct: 0, wrong: 40 },
    ],
    heldout: [
      { syndromePath: ['good', 's'], correct: 50, wrong: 10 },
      { syndromePath: ['bad', 's'], correct: 10, wrong: 30 },
    ],
  },
};
test('matched small population unresolved, identical enlarged complete counts support efficiency gain', () => {
  const a = evaluate(r);
  assert.equal(a.verdict, 'unresolved');
  const b = evaluate({
    ...r,
    reference: {
      ...r.reference,
      heldout: r.reference.heldout.map((x) => ({
        ...x,
        correct: x.correct * 10000,
        wrong: x.wrong * 10000,
      })),
    },
  });
  assert.equal(b.verdict, 'candidate-efficiency-improvement-certified');
  const prob = b.wouldBeCorrectFalseAbortProbability,
    lo = Number(prob.lower.numerator) / Number(prob.lower.denominator),
    hi = Number(prob.upper.numerator) / Number(prob.upper.denominator);
  assert.ok(lo <= 0.1 && hi >= 0.1);
  assert.equal(b.hardwareOrCausalCounterfactualProved, false);
});

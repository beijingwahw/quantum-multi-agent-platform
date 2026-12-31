import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFaultTolerantPipelineBudget } from '../src/research/ft-pipeline-budget.js';

const profile = {
  batches: [0, 10, 20, 30, 40].map((arrivalTick) => ({
    arrivalTick,
    relativeFeedbackDeadlineTicks: 30,
  })),
  initiationIntervalTicks: 8,
  completionLatencyTicks: 24,
  maxInFlight: 3,
};
const budget = { maxWaitingBatches: 0, maxDrainTick: 64 };

test('distinguishes pipelined throughput from end-to-end feedback deadline', () => {
  const result = evaluateFaultTolerantPipelineBudget(profile, budget);
  assert.equal(result.eligible, true);
  assert.deepEqual(result.starts, [0, 10, 20, 30, 40]);
  assert.equal(result.peakResponseTicks, 24);
  assert.equal(result.peakInFlight, 3);
  assert.equal(result.peakWaiting, 0);
  assert.equal(result.drainTick, 64);
  const strict = evaluateFaultTolerantPipelineBudget(
    {
      ...profile,
      batches: profile.batches.map((batch) => ({ ...batch, relativeFeedbackDeadlineTicks: 20 })),
    },
    budget,
  );
  assert.deepEqual(strict.reasons, ['feedback-deadline']);
  assert.deepEqual(strict.missedFeedbackBatchIndices, [0, 1, 2, 3, 4]);
  assert.deepEqual(strict.starts, result.starts);
});

test('tracks finite waiting backlog and drain with constrained in-flight capacity', () => {
  const result = evaluateFaultTolerantPipelineBudget({ ...profile, maxInFlight: 2 }, budget);
  assert.deepEqual(result.starts, [0, 10, 24, 34, 48]);
  assert.equal(result.peakInFlight, 2);
  assert.equal(result.peakWaiting, 1);
  assert.equal(result.peakResponseTicks, 32);
  assert.equal(result.drainTick, 72);
  assert.deepEqual(result.reasons, ['waiting-capacity', 'drain-deadline', 'feedback-deadline']);
  assert.deepEqual(result.missedFeedbackBatchIndices, [4]);
});

test('validates tick domains, sorted arrivals and safe sum endpoints', () => {
  assert.throws(
    () => evaluateFaultTolerantPipelineBudget({ ...profile, maxInFlight: 0 }, budget),
    /Invalid FT pipeline/,
  );
  assert.throws(
    () =>
      evaluateFaultTolerantPipelineBudget(
        { ...profile, batches: [{ arrivalTick: 1 }, { arrivalTick: 0 }] },
        budget,
      ),
    /sorted/,
  );
  assert.throws(
    () =>
      evaluateFaultTolerantPipelineBudget(
        { ...profile, batches: [{ arrivalTick: Number.MAX_SAFE_INTEGER }] },
        budget,
      ),
    /safe integer range/,
  );
});

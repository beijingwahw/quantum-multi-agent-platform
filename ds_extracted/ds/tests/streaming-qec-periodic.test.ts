import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStreamingQecPeriodic as evaluate,
  type StreamingQecPeriodicRequest,
} from '../src/research/streaming-qec-periodic.js';
const r: StreamingQecPeriodicRequest = {
  contextId: 'periodic',
  groundingProfileId: 'declared',
  tickUnit: 'tick',
  rounds: 4,
  firstArrivalTick: 0,
  periodTicks: 3,
  feedbackDeadlineTicks: 15,
  stages: [
    { stage: 'readout', resourceId: 'a', serviceTicks: 2 },
    { stage: 'syndrome-transfer', resourceId: 'b', serviceTicks: 2 },
    { stage: 'decode', resourceId: 'c', serviceTicks: 5 },
    { stage: 'feedback-transfer', resourceId: 'd', serviceTicks: 1 },
    { stage: 'controller-apply', resourceId: 'e', serviceTicks: 1 },
  ],
};
test('bottleneck recurrence preserves exact queue growth, total wait and deadline misses', () => {
  const a = evaluate(r);
  assert.equal(a.finalCompletionTick, '26');
  assert.equal(a.totalQueueWaitTicks, '12');
  assert.equal(a.maximumResponseTicks, '17');
  assert.equal(a.missedFeedbackRounds, '1');
  assert.equal(a.firstMissedRoundIndex, '3');
  const b = evaluate({ ...r, rounds: '1220000000' });
  assert.equal(b.exactEventCount, '6100000000');
  assert.equal(b.closedFormStageEvaluations, 5);
  assert.equal(b.hardwareThroughputOrDecoderAccuracyProved, false);
  assert.throws(
    () => evaluate({ ...r, stages: r.stages.map((s) => ({ ...s, resourceId: 'shared' })) }),
    /distinct/,
  );
});
test('128 independent explicit FIFO simulations match every preserved recurrence metric', () => {
  for (let trial = 0; trial < 128; trial++) {
    const n = 1 + (trial % 20),
      p = 1 + (trial % 7),
      first = trial % 6,
      deadline = 1 + (trial % 35),
      stages = r.stages.map((s, j) => ({
        ...s,
        serviceTicks: 1 + ((trial * 17 + j * 3 + trial * j) % 10),
      }));
    const a = evaluate({
      ...r,
      rounds: n,
      periodTicks: p,
      firstArrivalTick: first,
      feedbackDeadlineTicks: deadline,
      stages,
    });
    let arrivals = Array.from({ length: n }, (_, i) => first + i * p),
      totalWait = 0;
    for (const [j, s] of stages.entries()) {
      const starts: number[] = [],
        ends: number[] = [];
      for (let i = 0; i < n; i++) {
        const st = Math.max(arrivals[i]!, ends[i - 1] ?? 0);
        starts.push(st);
        ends.push(st + s.serviceTicks);
      }
      const waits = starts.map((v, i) => v - arrivals[i]!),
        sum = waits.reduce((x, y) => x + y, 0);
      totalWait += sum;
      assert.equal(a.stages[j]?.totalQueueWaitTicks, String(sum));
      assert.equal(a.stages[j]?.peakQueueWaitTicks, String(Math.max(...waits)));
      assert.equal(
        a.stages[j]?.peakWaitingRounds,
        String(Math.max(...arrivals.map((v, i) => i + 1 - starts.filter((x) => x <= v).length))),
      );
      assert.equal(a.stages[j]?.lastCompletionTick, String(ends[n - 1]));
      arrivals = ends;
    }
    const initial = Array.from({ length: n }, (_, i) => first + i * p),
      response = arrivals.map((x, i) => x - initial[i]!);
    assert.equal(a.finalCompletionTick, String(arrivals[n - 1]));
    assert.equal(a.totalQueueWaitTicks, String(totalWait));
    assert.equal(a.maximumResponseTicks, String(Math.max(...response)));
    assert.equal(a.missedFeedbackRounds, String(response.filter((x) => x > deadline).length));
    assert.equal(
      a.peakEndToEndOutstandingRounds,
      String(Math.max(...initial.map((v, i) => i + 1 - arrivals.filter((x) => x <= v).length))),
    );
  }
});

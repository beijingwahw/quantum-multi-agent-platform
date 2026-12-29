import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStreamingQecCertifiedCycle as evaluate,
  type StreamingQecCertifiedCycleRequest,
} from '../src/research/streaming-qec-certified-cycle.js';
const r: StreamingQecCertifiedCycleRequest = {
  contextId: 'cycle',
  groundingProfileId: 'declared',
  tickUnit: 'tick',
  rounds: '1000000000000',
  firstArrivalTick: 0,
  resources: ['a', 'b', 'c', 'd', 'e'],
  pattern: [
    { gapAfterTicks: 5, serviceTicks: [1, 2, 5, 1, 1] },
    { gapAfterTicks: 7, serviceTicks: [2, 1, 4, 2, 1] },
  ],
  feedbackDeadlineTicks: 9,
  maxExplicitRounds: 20,
};
test('trillion-round stable cycle contracts only after exact signed-state repetition', () => {
  const a = evaluate(r);
  assert.ok(a.certificate);
  assert.ok(a.explicitRounds < 20);
  assert.equal(BigInt(a.skippedRounds) + BigInt(a.explicitRounds), 1000000000000n);
  assert.equal(a.stageServiceEvents, '5000000000000');
  assert.equal(a.pendingQueueCensusOrHardwareAccuracyProved, false);
  assert.throws(
    () => evaluate({ ...r, pattern: [{ gapAfterTicks: 1, serviceTicks: [1, 1, 5, 1, 1] }] }),
    /budget/,
  );
});
test('60 heterogeneous runs agree with independent explicit response, waits and deadline census', () => {
  for (let trial = 0; trial < 60; trial++) {
    const n = 30 + (trial % 50),
      first = trial % 9,
      deadline = 1 + (trial % 25),
      pattern = Array.from({ length: 1 + (trial % 4) }, (_, i) => ({
        gapAfterTicks: 8 + ((i + trial) % 5),
        serviceTicks: [0, 1, 2, 3, 4].map((j) => 1 + ((trial * 3 + i * 7 + j * 11) % 8)) as [
          number,
          number,
          number,
          number,
          number,
        ],
      }));
    const a = evaluate({
      ...r,
      rounds: n,
      pattern,
      firstArrivalTick: first,
      feedbackDeadlineTicks: deadline,
      maxExplicitRounds: n,
    });
    const frontier = [0, 0, 0, 0, 0],
      waits = [0, 0, 0, 0, 0],
      peaks = [0, 0, 0, 0, 0],
      busy = [0, 0, 0, 0, 0];
    let release = first,
      miss = 0,
      peakResponse = 0;
    for (let i = 0; i < n; i++) {
      let ready = release;
      const p = pattern[i % pattern.length]!;
      for (let j = 0; j < 5; j++) {
        const start = Math.max(ready, frontier[j]!),
          w = start - ready;
        waits[j]! += w;
        peaks[j] = Math.max(peaks[j]!, w);
        busy[j]! += p.serviceTicks[j]!;
        ready = start + p.serviceTicks[j]!;
        frontier[j] = ready;
      }
      if (ready - release > deadline) miss++;
      peakResponse = Math.max(peakResponse, ready - release);
      release += p.gapAfterTicks;
    }
    assert.deepEqual(a.finalStageFrontiers, frontier.map(String));
    assert.deepEqual(a.totalStageQueueWaitTicks, waits.map(String));
    assert.deepEqual(a.peakStageQueueWaitTicks, peaks.map(String));
    assert.deepEqual(a.stageBusyTicks, busy.map(String));
    assert.equal(a.missedFeedbackRounds, String(miss));
    assert.equal(a.maximumResponseTicks, String(peakResponse));
  }
});

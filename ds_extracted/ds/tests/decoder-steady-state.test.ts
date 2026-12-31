import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDecoderSteadyState as evaluate,
  type DecoderSteadyStateRequest,
} from '../src/research/decoder-steady-state.js';
import { evaluateDecoderWindowPipeline } from '../src/research/decoder-window-pipeline.js';
const layer = {
  id: 'cnn',
  leftRadius: 1,
  rightRadius: 1,
  initiationTicks: 1,
  latencyTicks: 9,
  maxInFlight: 9,
  recurrentState: false,
  maxRetainedInputRows: 2,
};
const r: DecoderSteadyStateRequest = {
  contextId: 'regular',
  modelDigest: 'fixed',
  tickUnit: 'tick',
  syndromePeriodTicks: 1,
  reactionDeadlineTicks: 20,
  layers: [layer, { ...layer, id: 'cnn2' }],
};
test('one-tick steady throughput with twenty-tick reaction latency is not a contradiction', () => {
  const a = evaluate(r);
  assert.equal(a.throughputAdmitted, true);
  assert.equal(a.exactStableLatencyTicks, '20');
  assert.equal(a.admitted, true);
  assert.equal(evaluate({ ...r, reactionDeadlineTicks: 19 }).reactionAdmitted, false);
  assert.equal(
    evaluate({ ...r, layers: [{ ...layer, recurrentState: true }] }).throughputAdmitted,
    false,
  );
  assert.equal(
    evaluate({ ...r, layers: [{ ...layer, maxRetainedInputRows: 1 }] }).bufferAdmitted,
    false,
  );
});
test('60 stable profiles agree with finite causal replay away from the closing boundary', () => {
  for (let trial = 0; trial < 60; trial++) {
    const p = 1 + (trial % 5),
      layers = [0, 1, 2].map((j) => {
        const d = 1 + ((trial * 7 + j * 3) % 12);
        return {
          ...layer,
          id: String(j),
          leftRadius: (trial + j) % 3,
          rightRadius: (trial * 3 + j) % 3,
          initiationTicks: p,
          latencyTicks: d,
          maxInFlight: Math.ceil(d / p),
          maxRetainedInputRows: 10,
        };
      });
    const a = evaluate({ ...r, syndromePeriodTicks: p, reactionDeadlineTicks: 100, layers });
    const b = evaluateDecoderWindowPipeline({
      contextId: r.contextId,
      modelDigest: r.modelDigest,
      tickUnit: r.tickUnit,
      roundArrivalTicks: Array.from({ length: 40 }, (_, i) => i * p),
      streamClosedTick: 40 * p,
      feedbackDeadlineTicks: 100,
      layers,
      maxWork: 10000,
    });
    assert.equal(a.throughputAdmitted, true);
    const expected = Number(a.exactStableLatencyTicks);
    for (let i = 0; i < 25; i++)
      assert.equal(Number(b.feedbackCompletionTicks[i]) - i * p, expected);
    for (const [j, l] of layers.entries())
      assert.ok(b.layers[j]!.peakRetainedInputRows >= l.leftRadius + l.rightRadius);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDecoderWindowPipeline as evaluate,
  type DecoderWindowPipelineRequest,
} from '../src/research/decoder-window-pipeline.js';
const layer = {
  id: 'one',
  leftRadius: 1,
  rightRadius: 1,
  initiationTicks: 1,
  latencyTicks: 1,
  maxInFlight: 1,
  recurrentState: false,
  maxRetainedInputRows: 10,
};
const r: DecoderWindowPipelineRequest = {
  contextId: 'window',
  modelDigest: 'fixed',
  tickUnit: 'tick',
  roundArrivalTicks: [0, 5, 10, 15],
  streamClosedTick: 20,
  feedbackDeadlineTicks: 12,
  layers: [layer, { ...layer, id: 'two' }],
  maxWork: 1000,
};
test('two right-context layers expose two-round lookahead, and tail waits for actual closure', () => {
  const a = evaluate(r);
  assert.equal(a.lookaheadRounds, 2);
  assert.equal(a.feedbackCompletionTicks[0], '12');
  assert.equal(a.feedbackCompletionTicks.at(-1), '23');
  assert.equal(a.hardwareDecoderAccuracyOrLatencyProved, false);
  const b = evaluate({ ...r, streamClosedTick: 15 });
  assert.ok(Number(b.feedbackCompletionTicks.at(-1)) < 23);
  assert.throws(() => evaluate({ ...r, streamClosedTick: 14 }), /pipeline/);
});
test('recurrent state serialization and tight retained input-row capacity are distinct gates', () => {
  const q = {
    ...r,
    roundArrivalTicks: [0, 0, 0, 0],
    streamClosedTick: 0,
    layers: [
      {
        ...layer,
        leftRadius: 0,
        rightRadius: 0,
        latencyTicks: 4,
        maxInFlight: 4,
        initiationTicks: 1,
        recurrentState: true,
        maxRetainedInputRows: 0,
      },
    ],
  };
  const a = evaluate(q);
  assert.deepEqual(a.layers[0]?.starts, ['0', '4', '8', '12']);
  assert.equal(a.layers[0]?.peakRetainedInputRows, 3);
  assert.equal(a.admitted, false);
  const b = evaluate({
    ...q,
    layers: [{ ...q.layers[0]!, recurrentState: false, maxRetainedInputRows: 4 }],
  });
  assert.deepEqual(b.layers[0]?.starts, ['0', '1', '2', '3']);
  assert.equal(b.admitted, true);
});

test('80 independent explicit window dependency and retained-buffer sweeps match all layer timings', () => {
  for (let trial = 0; trial < 80; trial++) {
    const n = 1 + (trial % 10),
      arrivals = Array.from({ length: n }, (_, i) => i * (trial % 4)),
      close = arrivals[n - 1]! + (trial % 3),
      layers = [0, 1].map((j) => ({
        ...layer,
        id: String(j),
        leftRadius: (trial + j) % 4,
        rightRadius: (trial * 3 + j) % 4,
        latencyTicks: 1 + ((trial + j) % 5),
        initiationTicks: 1 + ((trial * 7 + j) % 3),
        maxInFlight: 1 + ((trial + j) % 4),
        recurrentState: (trial + j) % 3 === 0,
      }));
    const a = evaluate({
      ...r,
      roundArrivalTicks: arrivals,
      streamClosedTick: close,
      layers,
      maxWork: 10000,
    });
    let input = arrivals;
    for (const [j, l] of layers.entries()) {
      const starts: number[] = [],
        ends: number[] = [];
      for (let i = 0; i < n; i++) {
        const window = input.slice(
          Math.max(0, i - l.leftRadius),
          Math.min(n, i + l.rightRadius + 1),
        );
        const st = Math.max(
          ...window,
          i + l.rightRadius >= n ? close : 0,
          i > 0 ? starts[i - 1]! + l.initiationTicks : 0,
          i >= l.maxInFlight ? ends[i - l.maxInFlight]! : 0,
          l.recurrentState && i > 0 ? ends[i - 1]! : 0,
        );
        starts.push(st);
        ends.push(st + l.latencyTicks);
      }
      const lastUse = input.map((_v, k) =>
        Math.max(...starts.filter((_x, i) => k >= i - l.leftRadius && k <= i + l.rightRadius)),
      );
      const peak = Math.max(
        ...input.map((t) => input.filter((v, k) => v <= t && t < lastUse[k]!).length),
      );
      assert.deepEqual(a.layers[j]?.starts, starts.map(String));
      assert.deepEqual(a.layers[j]?.completions, ends.map(String));
      assert.equal(a.layers[j]?.peakRetainedInputRows, peak);
      input = ends;
    }
  }
});

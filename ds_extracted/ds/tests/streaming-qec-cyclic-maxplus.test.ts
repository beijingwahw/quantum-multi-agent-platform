import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStreamingQecCyclic as evaluate,
  type StreamingQecCyclicRequest,
} from '../src/research/streaming-qec-cyclic-maxplus.js';
const r: StreamingQecCyclicRequest = {
  contextId: 'cyclic',
  groundingProfileId: 'declared',
  tickUnit: 'tick',
  rounds: 4,
  firstArrivalTick: 0,
  resources: ['a', 'b', 'c', 'd', 'e'],
  pattern: [{ gapAfterTicks: 3, serviceTicks: [2, 2, 5, 1, 1] }],
  maxWork: 100000,
};
test('trillion-round max-plus reference matches homogeneous closed form final frontier', () => {
  const a = evaluate({ ...r, rounds: '1000000000000' });
  assert.equal(a.finalCompletionTick, '5000000000006');
  assert.equal(a.stageServiceEvents, '5000000000000');
  assert.ok(a.matrixMultiplications < 100);
  assert.equal(a.perRoundLatencyOrDeadlineMetricsProved, false);
  assert.throws(() => evaluate({ ...r, maxWork: 1 }), /budget|work/);
});
test('80 explicit heterogeneous periodic FIFO traces match every max-plus frontier and busy counter', () => {
  for (let trial = 0; trial < 80; trial++) {
    const n = 1 + (trial % 37),
      first = trial % 8,
      pattern = Array.from({ length: 1 + (trial % 5) }, (_, i) => ({
        gapAfterTicks: 1 + ((trial * 3 + i * 7) % 9),
        serviceTicks: [0, 1, 2, 3, 4].map(
          (j) => 1 + ((trial * 7 + i * 3 + j * 11 + i * j) % 13),
        ) as [number, number, number, number, number],
      }));
    const a = evaluate({ ...r, rounds: n, firstArrivalTick: first, pattern });
    const frontier = [0, 0, 0, 0, 0],
      busy = [0, 0, 0, 0, 0];
    let release = first;
    for (let i = 0; i < n; i++) {
      const p = pattern[i % pattern.length]!;
      let ready = release;
      for (let j = 0; j < 5; j++) {
        ready = Math.max(ready, frontier[j]!) + p.serviceTicks[j]!;
        frontier[j] = ready;
        busy[j]! += p.serviceTicks[j]!;
      }
      release += p.gapAfterTicks;
    }
    assert.deepEqual(a.finalStageFrontiers, frontier.map(String));
    assert.deepEqual(a.stageBusyTicks, busy.map(String));
    assert.equal(a.nextArrivalTick, String(release));
  }
});

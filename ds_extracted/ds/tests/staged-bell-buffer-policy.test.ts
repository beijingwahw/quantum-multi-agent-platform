import test from 'node:test';
import assert from 'node:assert/strict';
import {
  replayStagedBellBuffer as replay,
  type StagedBellBufferRequest,
} from '../src/research/staged-bell-buffer-policy.js';
type Event = StagedBellBufferRequest['events'][number];
const arrival = (tick: number, lane: number, slot: number, id: string, expiresAt = 100): Event => ({
  kind: 'arrival',
  tick,
  lane,
  slot,
  pair: { id, expiresAt },
});
const scan = (tick: number): Event => ({ kind: 'scan', tick });
const consume = (tick: number, requestId: string): Event => ({ kind: 'consume', tick, requestId });
const complete = (tick: number, lane: number, id: string): Event => ({
  kind: 'complete',
  tick,
  lane,
  success: true,
  output: { id, expiresAt: 100 },
});
const base = {
  lanes: 2,
  backgroundSlots: 2,
  finalAdmissionLimit: 1,
  attemptNumerator: 1,
  attemptDenominator: 4,
  maxWork: 10000,
  decisionTickets: [3, 0],
};
test('unchanged selected background generations never resample a declined ticket; changing one permits a new decision', () => {
  const result = replay({
    ...base,
    events: [
      arrival(0, 0, 0, 'g'),
      arrival(1, 0, 0, 'a'),
      arrival(2, 0, 1, 'b', 6),
      scan(3),
      scan(4),
      scan(5),
      arrival(6, 0, 1, 'c'),
      complete(7, 0, 'star'),
      consume(8, 'blocked'),
      complete(9, 0, 'new-g'),
      consume(10, 'served'),
    ],
  });
  assert.equal(result.status, 'replayed');
  assert.equal(result.counters.ticketsUsed, 2);
  assert.equal(result.counters.backgroundStarts, 1);
  assert.equal(result.counters.finalStarts, 1);
  assert.equal(result.counters.unserved, 1);
  assert.equal(result.counters.consumed, 1);
  const failed = result.trace.find((e) => e.kind === 'unserved')!;
  assert.equal(failed.unreservedServiceMemories, 1);
  assert.equal(failed.eligibleServiceMemories, 0);
  assert.deepEqual(
    result.trace.filter((e) => e.kind === 'background-declined').map((e) => e.pairIds),
    [['a', 'b']],
  );
});
test('background purification leaves G consumable and background failure does not discard G', () => {
  const start = [arrival(0, 0, 0, 'g'), arrival(1, 0, 0, 'a'), arrival(2, 0, 1, 'b')];
  const first = replay({
    ...base,
    decisionTickets: [0],
    events: [
      ...start,
      consume(3, 'service'),
      { kind: 'complete', tick: 4, lane: 0, success: false },
    ],
  });
  assert.equal(first.counters.consumed, 1);
  assert.equal(first.trace.find((e) => e.kind === 'background-start')?.eligibleServiceMemories, 1);
  const second = replay({
    ...base,
    decisionTickets: [0],
    events: [
      ...start,
      { kind: 'complete', tick: 3, lane: 0, success: false },
      consume(4, 'service'),
    ],
  });
  assert.deepEqual(second.trace.find((e) => e.kind === 'consume')?.pairIds, ['g']);
});
test('FIFO wait does not reserve G, and consumed G invalidates the old final admission candidate', () => {
  const result = replay({
    ...base,
    decisionTickets: [0, 0],
    events: [
      arrival(0, 0, 0, 'g0'),
      arrival(1, 0, 0, 'a0'),
      arrival(2, 0, 1, 'b0'),
      complete(3, 0, 'star0'),
      arrival(4, 1, 0, 'g1'),
      arrival(5, 1, 0, 'a1'),
      arrival(6, 1, 1, 'b1'),
      complete(7, 1, 'star1'),
      consume(8, 'available'),
      complete(9, 0, 'new0'),
      scan(10),
    ],
  });
  assert.equal(result.status, 'replayed');
  assert.equal(result.counters.finalStarts, 1);
  assert.deepEqual(result.trace.find((e) => e.kind === 'consume')?.pairIds, ['g1']);
  assert.deepEqual(result.finalLanes?.[1]?.g?.id, 'star1');
  assert.deepEqual(result.waitingFinalLanes, []);
  assert.ok(result.trace.every((e) => e.finalActive <= 1 && e.unreservedServiceMemories >= 1));
});
test('expiry and absent decision tickets cannot produce an unverified completed replay', () => {
  assert.equal(
    replay({
      ...base,
      decisionTickets: [],
      events: [arrival(0, 0, 0, 'g'), arrival(1, 0, 0, 'a'), arrival(2, 0, 1, 'b')],
    }).status,
    'incomplete',
  );
  assert.throws(
    () =>
      replay({
        ...base,
        decisionTickets: [0],
        events: [
          arrival(0, 0, 0, 'g'),
          arrival(1, 0, 0, 'a', 3),
          arrival(2, 0, 1, 'b'),
          complete(3, 0, 'impossible'),
        ],
      }),
    /expired input/,
  );
  assert.throws(
    () => replay({ ...base, events: [arrival(0, 0, 0, 'g'), arrival(1, 0, 0, 'g')] }),
    /reused/,
  );
});

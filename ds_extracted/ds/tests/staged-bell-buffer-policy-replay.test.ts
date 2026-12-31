import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  replayStagedBellBuffer,
  type StagedBellBufferRequest,
} from '../src/research/staged-bell-buffer-policy.js';
import { verifyStagedBellBufferPolicy } from '../src/research/staged-bell-buffer-policy-replay.js';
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

test('independent staged buffer replay matches expiry/resampling, queue invalidation, background failure and exact trace counters', () => {
  const cases: StagedBellBufferRequest[] = [
    {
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
    },
    {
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
    },
    {
      ...base,
      decisionTickets: [0],
      events: [
        arrival(0, 0, 0, 'g'),
        arrival(1, 0, 0, 'a'),
        arrival(2, 0, 1, 'b'),
        consume(3, 'service'),
        { kind: 'complete', tick: 4, lane: 0, success: false },
      ],
    },
  ];
  for (const r of cases) {
    const e = replayStagedBellBuffer(r);
    assert.equal(verifyStagedBellBufferPolicy(r, e).status, 'verified-staged-bell-buffer-policy');
    assert.equal(
      verifyStagedBellBufferPolicy(r, { ...e, work: e.work + 1 }).status,
      'proof-mismatch',
    );
    const forged = structuredClone(e);
    forged.trace[0]!.eligibleServiceMemories++;
    assert.equal(verifyStagedBellBufferPolicy(r, forged).status, 'proof-mismatch');
  }
  const r = { ...cases[0]!, decisionTickets: [] };
  assert.equal(
    verifyStagedBellBufferPolicy(r, replayStagedBellBuffer(r)).status,
    'producer-withheld',
  );
});

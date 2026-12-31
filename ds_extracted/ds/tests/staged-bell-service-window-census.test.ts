import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyStagedBellServiceWindowCensus } from '../src/research/staged-bell-service-window-census.js';
import type { StagedBellBufferRequest } from '../src/research/staged-bell-buffer-policy.js';
type Event = StagedBellBufferRequest['events'][number];
const arrival = (tick: number, lane: number, slot: number, id: string): Event => ({
    kind: 'arrival',
    tick,
    lane,
    slot,
    pair: { id, expiresAt: 100 },
  }),
  complete = (tick: number, lane: number, id: string): Event => ({
    kind: 'complete',
    tick,
    lane,
    success: true,
    output: { id, expiresAt: 100 },
  });
test('background stage leaves service window open; final reservation closes it; final output creates new window', () => {
  const trace: StagedBellBufferRequest = {
    lanes: 2,
    backgroundSlots: 2,
    finalAdmissionLimit: 1,
    attemptNumerator: 1,
    attemptDenominator: 1,
    decisionTickets: [0],
    maxWork: 10000,
    events: [
      arrival(0, 0, 0, 'g'),
      arrival(1, 0, 0, 'a'),
      arrival(2, 0, 1, 'b'),
      complete(3, 0, 'star'),
      arrival(4, 1, 0, 'g1'),
      { kind: 'consume', tick: 5, requestId: 'q' },
      complete(6, 0, 'new'),
    ],
  };
  const p = certifyStagedBellServiceWindowCensus({
    communicationQubit: 'C',
    trace,
    horizonTicks: 8,
  });
  assert.equal(p.status, 'certified-staged-Bell-service-window-census');
  assert.deepEqual(
    p.certificate?.windows.map((x) => [x.id, x.availableAt, x.expiresAt, x.closingReason]),
    [
      ['g', 0, 3, 'final-purification-reservation'],
      ['g1', 4, 6, 'consumed'],
      ['new', 6, 9, 'declared-horizon'],
    ],
  );
});

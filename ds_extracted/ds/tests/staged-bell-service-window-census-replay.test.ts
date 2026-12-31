import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyStagedBellServiceWindowCensus } from '../src/research/staged-bell-service-window-census.js';
import { verifyStagedBellServiceWindowCensus } from '../src/research/staged-bell-service-window-census-replay.js';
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
test('independent opening and closure census detects false availability through final purification', () => {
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
  const r = { communicationQubit: 'C', trace, horizonTicks: 8 },
    p = certifyStagedBellServiceWindowCensus(r);
  assert.equal(
    verifyStagedBellServiceWindowCensus(r, p).status,
    'verified-staged-Bell-service-window-census',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyStagedBellServiceWindowCensus(r, {
      ...p,
      certificate: {
        ...p.certificate,
        windows: [
          { ...p.certificate.windows[0]!, expiresAt: 6 },
          ...p.certificate.windows.slice(1),
        ],
      },
    }).status,
    'proof-mismatch',
  );
});

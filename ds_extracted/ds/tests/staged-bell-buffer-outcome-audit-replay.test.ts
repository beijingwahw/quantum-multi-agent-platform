import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditStagedBellBufferOutcomes,
  type StagedBellBufferOutcomeRequest,
} from '../src/research/staged-bell-buffer-outcome-audit.js';
import { verifyStagedBellBufferOutcomes } from '../src/research/staged-bell-buffer-outcome-audit-replay.js';
type Event = StagedBellBufferOutcomeRequest['replay']['events'][number];
const arrive = (tick: number, slot: number, id: string): Event => ({
  kind: 'arrival',
  tick,
  lane: 0,
  slot,
  pair: { id, expiresAt: 100 },
});
const pure = (i: number) =>
  Array.from({ length: 4 }, (_, j) => ({
    numerator: Number(i === j),
    denominator: 1,
  })) as unknown as StagedBellBufferOutcomeRequest['rawPairStates'][number]['state'];
const base: StagedBellBufferOutcomeRequest = {
  independence: 'independent-raw-bell-pairs-and-memory-channels',
  retentionPerTick: { numerator: 1, denominator: 1 },
  maxIntegerBits: 4096,
  maxStorageAgeTicks: 100,
  rawPairStates: [
    { id: 'g', state: pure(0) },
    { id: 'a', state: pure(0) },
    { id: 'b', state: pure(0) },
  ],
  replay: {
    lanes: 2,
    backgroundSlots: 2,
    finalAdmissionLimit: 1,
    attemptNumerator: 1,
    attemptDenominator: 1,
    decisionTickets: [0],
    maxWork: 10000,
    events: [
      arrive(0, 0, 'g'),
      arrive(1, 0, 'a'),
      arrive(2, 1, 'b'),
      { kind: 'complete', tick: 3, lane: 0, success: true, output: { id: 'star', expiresAt: 100 } },
      { kind: 'complete', tick: 4, lane: 0, success: true, output: { id: 'out', expiresAt: 100 } },
      { kind: 'consume', tick: 5, requestId: 'service' },
    ],
  },
};

test('independent admission, cumulative visibility, explicit Bell outcome bins and likelihood match original two-stage service', () => {
  for (const r of [base, { ...base, retentionPerTick: { numerator: 1, denominator: 2 } }]) {
    const e = auditStagedBellBufferOutcomes(r);
    assert.equal(e.status, 'evaluated');
    assert.equal(
      verifyStagedBellBufferOutcomes(r, e, 10000).status,
      'verified-staged-bell-buffer-outcomes',
    );
    assert.equal(
      verifyStagedBellBufferOutcomes(r, e, 1).status,
      'independent-staged-outcome-work-withheld',
    );
    if (e.status !== 'evaluated') assert.fail();
    const forged = { ...e, conditionalOutcomeLikelihood: { numerator: '0', denominator: '1' } };
    assert.equal(verifyStagedBellBufferOutcomes(r, forged, 10000).status, 'proof-mismatch');
  }
  const bad = {
    ...base,
    rawPairStates: base.rawPairStates.map((x) => (x.id === 'b' ? { ...x, state: pure(2) } : x)),
  };
  assert.equal(
    verifyStagedBellBufferOutcomes(bad, auditStagedBellBufferOutcomes(bad), 10000).status,
    'producer-withheld',
  );
});

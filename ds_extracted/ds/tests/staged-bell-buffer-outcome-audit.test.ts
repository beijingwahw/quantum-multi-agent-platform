import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditStagedBellBufferOutcomes as audit,
  type StagedBellBufferOutcomeRequest,
} from '../src/research/staged-bell-buffer-outcome-audit.js';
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
test('ideal buffered event trace composes actual conditional purification states through two stages and service', () => {
  const result = audit(base);
  assert.equal(result.status, 'evaluated');
  if (result.status !== 'evaluated') assert.fail();
  assert.deepEqual(result.conditionalOutcomeLikelihood, { numerator: '1', denominator: '1' });
  assert.deepEqual(
    result.outcomes.map((x) => x.outputId),
    ['star', 'out'],
  );
  assert.deepEqual(result.consumed[0]?.targetFidelity, { numerator: '1', denominator: '1' });
});
test('declared successful outcome with orthogonal Bell parity is rejected by the ideal replay model', () => {
  const result = audit({
    ...base,
    rawPairStates: base.rawPairStates.map((p) => (p.id === 'b' ? { ...p, state: pure(2) } : p)),
  });
  assert.equal(result.status, 'impossible-declared-purification-outcome');
  assert.equal(result.outcomes, null);
});
test('visibility retention is applied through storage and completion; likelihood remains conditional on declared outcomes', () => {
  const result = audit({ ...base, retentionPerTick: { numerator: 1, denominator: 2 } });
  assert.equal(result.status, 'evaluated');
  if (result.status !== 'evaluated') assert.fail();
  const value = result.consumed[0]!.targetFidelity;
  assert.ok(BigInt(value.numerator) < BigInt(value.denominator));
  assert.ok(
    BigInt(result.conditionalOutcomeLikelihood.numerator) <
      BigInt(result.conditionalOutcomeLikelihood.denominator),
  );
  assert.throws(() => audit({ ...base, maxStorageAgeTicks: 1 }), /over-age/);
  assert.throws(() => audit({ ...base, rawPairStates: base.rawPairStates.slice(1) }), /population/);
});

test('expiry-caused failure is not silently interpreted as a Bell-parity rejection', () => {
  const events = base.replay.events
    .slice(0, 3)
    .map((e) =>
      e.kind === 'arrival' && e.pair.id === 'a' ? { ...e, pair: { ...e.pair, expiresAt: 3 } } : e,
    );
  const result = audit({
    ...base,
    replay: {
      ...base.replay,
      events: [...events, { kind: 'complete', tick: 3, lane: 0, success: false }],
    },
  });
  assert.equal(result.status, 'expiration-outcome-not-a-dejmps-sample');
  assert.equal(result.outcomes, null);
});

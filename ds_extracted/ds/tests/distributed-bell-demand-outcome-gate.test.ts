import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDistributedBellDemandOutcomeGate } from '../src/research/distributed-bell-demand-outcome-gate.js';
import type { StagedBellBufferOutcomeRequest } from '../src/research/staged-bell-buffer-outcome-audit.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('match actual remote demand to staged-buffer consumption and withhold wrong request identity', () => {
  const timing = {
    gates: [{ id: 'remote', dataQubits: ['a', 'b'], durationTicks: 2, communicationQubit: 'C' }],
    supply: [{ id: 'pair', communicationQubit: 'C', availableAt: 1, expiresAt: 10 }],
    horizonTicks: 15,
    maximumWork: 1000,
  };
  const trace: StagedBellBufferOutcomeRequest = {
    replay: {
      lanes: 2,
      backgroundSlots: 2,
      finalAdmissionLimit: 1,
      attemptNumerator: 0,
      attemptDenominator: 1,
      decisionTickets: [],
      events: [
        { kind: 'arrival', tick: 1, lane: 0, slot: 0, pair: { id: 'pair', expiresAt: 10 } },
        { kind: 'consume', tick: 1, requestId: 'remote' },
      ],
      maxWork: 1000,
    },
    independence: 'independent-raw-bell-pairs-and-memory-channels',
    rawPairStates: [{ id: 'pair', state: [f(3, 4), f(1, 4), f(0), f(0)] }],
    retentionPerTick: f(1),
    maxStorageAgeTicks: 20,
    maxIntegerBits: 128,
  };
  const r = {
      timing,
      channelTraces: [{ communicationQubit: 'C', trace }],
      minimumConsumedPairFidelity: f(4, 5),
      maximumIntegerBits: 128,
    },
    p = certifyDistributedBellDemandOutcomeGate(r);
  assert.equal(p.status, 'certified-distributed-Bell-demand-outcome-gate');
  assert.equal(p.certificate?.allConsumedPairsMeetThreshold, false);
  assert.equal(
    certifyDistributedBellDemandOutcomeGate({ ...r, minimumConsumedPairFidelity: f(3, 4) })
      .certificate?.allConsumedPairsMeetThreshold,
    true,
  );
  const altered = {
    ...trace,
    replay: {
      ...trace.replay,
      events: [trace.replay.events[0]!, { kind: 'consume' as const, tick: 1, requestId: 'other' }],
    },
  };
  assert.equal(
    certifyDistributedBellDemandOutcomeGate({
      ...r,
      channelTraces: [{ communicationQubit: 'C', trace: altered }],
    }).status,
    'distributed-Bell-consumption-identity-mismatch',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDistributedBellBufferArchitectureFrontier } from '../src/research/distributed-bell-buffer-architecture-frontier.js';
import type { StagedBellBufferOutcomeRequest } from '../src/research/staged-bell-buffer-outcome-audit.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator }),
  gates = [{ id: 'remote', dataQubits: ['a', 'b'], durationTicks: 2, communicationQubit: 'C' }];
function model(lanes: number, tick: number) {
  const timing = {
    gates,
    supply: [{ id: 'pair', communicationQubit: 'C', availableAt: tick, expiresAt: 10 }],
    horizonTicks: 15,
    maximumWork: 1000,
  };
  const trace: StagedBellBufferOutcomeRequest = {
    replay: {
      lanes,
      backgroundSlots: 2,
      finalAdmissionLimit: 1,
      attemptNumerator: 0,
      attemptDenominator: 1,
      decisionTickets: [],
      events: [
        { kind: 'arrival', tick, lane: 0, slot: 0, pair: { id: 'pair', expiresAt: 10 } },
        { kind: 'consume', tick, requestId: 'remote' },
      ],
      maxWork: 1000,
    },
    independence: 'independent-raw-bell-pairs-and-memory-channels',
    rawPairStates: [{ id: 'pair', state: [f(3, 4), f(1, 4), f(0), f(0)] }],
    retentionPerTick: f(1),
    maxStorageAgeTicks: 20,
    maxIntegerBits: 128,
  };
  return {
    timing,
    channelTraces: [{ communicationQubit: 'C', trace }],
    minimumConsumedPairFidelity: f(3, 4),
    maximumIntegerBits: 128,
  };
}
test('finite buffer architecture frontier retains faster nine-memory and slower six-memory options and removes dominated candidates', () => {
  const caps = {
      maximumCompletionTicks: 10,
      maximumTotalEntanglementWaitTicks: 10,
      maximumTotalCommunicationQueueWaitTicks: 10,
      maximumMemoryAllocationPerNode: 12,
    },
    r = {
      candidates: [
        { id: 'small', model: model(2, 3) },
        { id: 'fast', model: model(3, 1) },
        { id: 'dominated', model: model(4, 3) },
      ],
      caps,
      maximumCandidates: 3,
    },
    p = certifyDistributedBellBufferArchitectureFrontier(r);
  assert.equal(p.status, 'certified-distributed-Bell-buffer-architecture-frontier');
  assert.deepEqual(
    p.certificate?.frontier.map((x) => x.id),
    ['fast', 'small'],
  );
  assert.equal(p.certificate?.selectedId, 'fast');
  assert.equal(
    certifyDistributedBellBufferArchitectureFrontier({
      ...r,
      caps: { ...caps, maximumMemoryAllocationPerNode: 6 },
    }).certificate?.selectedId,
    'small',
  );
});

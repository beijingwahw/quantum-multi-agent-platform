import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDistributedBellBufferArchitectureFrontier } from '../src/research/distributed-bell-buffer-architecture-frontier.js';
import { verifyDistributedBellBufferArchitectureFrontier } from '../src/research/distributed-bell-buffer-architecture-frontier-replay.js';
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
test('independent pairwise architecture dominance census detects omitted frontier candidate', () => {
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
  assert.equal(
    verifyDistributedBellBufferArchitectureFrontier(r, p).status,
    'verified-distributed-Bell-buffer-architecture-frontier',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyDistributedBellBufferArchitectureFrontier(r, {
      ...p,
      certificate: { ...p.certificate, frontier: p.certificate.frontier.slice(0, 1) },
    }).status,
    'proof-mismatch',
  );
});

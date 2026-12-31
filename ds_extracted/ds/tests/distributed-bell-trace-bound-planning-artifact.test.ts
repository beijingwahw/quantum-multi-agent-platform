import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileDistributedBellTraceBoundPlanningArtifact } from '../src/core/qpu/distributed-bell-trace-bound-planning-artifact.js';
import type { StagedBellBufferOutcomeRequest } from '../src/research/staged-bell-buffer-outcome-audit.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('derive service from actual trace and refuse a counterfactual earlier arrival/consume mismatch', () => {
  const timing = {
    gates: [{ id: 'remote', dataQubits: ['a', 'b'], durationTicks: 2, communicationQubit: 'C' }],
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
      minimumConsumedPairFidelity: f(3, 4),
      maximumIntegerBits: 128,
      caps: {
        maximumCompletionTicks: 3,
        maximumTotalEntanglementWaitTicks: 1,
        maximumTotalCommunicationQueueWaitTicks: 0,
        maximumMemoryAllocationPerNode: 6,
      },
    },
    p = compileDistributedBellTraceBoundPlanningArtifact(r);
  assert.equal(p.certificate?.admitted, true);
  assert.deepEqual(p.certificate?.derivedSupply, [
    { id: 'pair', communicationQubit: 'C', availableAt: 1, expiresAt: 2 },
  ]);
  const changed = {
    ...trace,
    replay: {
      ...trace.replay,
      events: [
        {
          kind: 'arrival' as const,
          tick: 0,
          lane: 0,
          slot: 0,
          pair: { id: 'pair', expiresAt: 10 },
        },
        trace.replay.events[1]!,
      ],
    },
  };
  assert.equal(
    compileDistributedBellTraceBoundPlanningArtifact({
      ...r,
      channelTraces: [{ communicationQubit: 'C', trace: changed }],
    }).status,
    'distributed-Bell-trace-causal-match-withheld',
  );
});

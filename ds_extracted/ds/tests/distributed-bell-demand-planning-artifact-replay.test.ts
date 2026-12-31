import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileDistributedBellDemandPlanningArtifact } from '../src/core/qpu/distributed-bell-demand-planning-artifact.js';
import { verifyDistributedBellDemandPlanningArtifact } from '../src/core/qpu/distributed-bell-demand-planning-artifact-replay.js';
import type { StagedBellBufferOutcomeRequest } from '../src/research/staged-bell-buffer-outcome-audit.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('independent planning replay rejects forged admission under insufficient memory', () => {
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
  const model = {
      timing,
      channelTraces: [{ communicationQubit: 'C', trace }],
      minimumConsumedPairFidelity: f(3, 4),
      maximumIntegerBits: 128,
    },
    r = {
      model,
      maximumCompletionTicks: 3,
      maximumTotalEntanglementWaitTicks: 1,
      maximumTotalCommunicationQueueWaitTicks: 0,
      maximumMemoryAllocationPerNode: 5,
    },
    p = compileDistributedBellDemandPlanningArtifact(r);
  assert.equal(verifyDistributedBellDemandPlanningArtifact(r, p).certificate?.admitted, false);
  assert.ok(p.certificate);
  assert.equal(
    verifyDistributedBellDemandPlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, admitted: true },
    }).status,
    'proof-mismatch',
  );
});

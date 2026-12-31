import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDistributedBellFiniteScenarioAdmission } from '../src/research/distributed-bell-finite-scenario-admission.js';
import { verifyDistributedBellFiniteScenarioAdmission } from '../src/research/distributed-bell-finite-scenario-admission-replay.js';
import type { StagedBellBufferOutcomeRequest } from '../src/research/staged-bell-buffer-outcome-audit.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('finite declared Bell trace scenario bracket distinguishes admitted rejected and unresolved mass', () => {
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
      maximumMemoryAllocationPerNode: 6,
    };

  const lateTrace: StagedBellBufferOutcomeRequest = {
    ...trace,
    replay: {
      ...trace.replay,
      events: [
        { kind: 'arrival', tick: 2, lane: 0, slot: 0, pair: { id: 'pair', expiresAt: 10 } },
        { kind: 'consume', tick: 2, requestId: 'remote' },
      ],
    },
  };
  const late = {
    ...model,
    timing: {
      ...timing,
      supply: [{ id: 'pair', communicationQubit: 'C', availableAt: 2, expiresAt: 10 }],
    },
    channelTraces: [{ communicationQubit: 'C', trace: lateTrace }],
  };
  const unresolved = { ...model, timing: { ...timing, supply: [] } };
  const { model: ignored, ...caps } = r;
  assert.equal(ignored, model);
  const fraction = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
  const request = {
    scenarios: [
      { id: 'early', probability: fraction(1, 2), model },
      { id: 'late', probability: fraction(1, 4), model: late },
      { id: 'unresolved', probability: fraction(1, 4), model: unresolved },
    ],
    caps,
    minimumAdmissionProbability: fraction(2, 3),
    maximumScenarios: 3,
    maxRationalBits: 128,
  };
  const p = certifyDistributedBellFiniteScenarioAdmission(request);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.rows.map((x) => x.classification),
    ['admitted', 'verified-rejected', 'unresolved-proof'],
  );
  assert.deepEqual(p.certificate.admissionProbabilityLower, fraction(1, 2));
  assert.deepEqual(p.certificate.admissionProbabilityUpper, fraction(3, 4));
  assert.equal(p.certificate.decision, 'target-unresolved');
  assert.equal(
    verifyDistributedBellFiniteScenarioAdmission(request, p).status,
    'verified-Bell-finite-scenario-admission-bracket',
  );
});

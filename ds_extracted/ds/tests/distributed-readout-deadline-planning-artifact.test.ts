import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileDistributedReadoutDeadlinePlanningArtifact } from '../src/core/qpu/distributed-readout-deadline-planning-artifact.js';
import { verifyDistributedReadoutDeadlinePlanningArtifact } from '../src/core/qpu/distributed-readout-deadline-planning-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complete declared serial deadline plan permits faster but more expensive feedback batch', () => {
  const r = {
    qubitsPerRegister: 1,
    pairs: 2,
    coherentPairLimit: 2,
    maximumTransmittedQubits: 4,
    maximumClassicalReplyBits: 4,
    maximumTotalControlledCalls: 1,
    maximumClockQueriesPerBatch: 1,
    epsilon: f(1),
    failureTarget: f(1),
    maximumStates: 1000,
    maximumWork: 10000,
    maxRationalBits: 256,
    serialTiming: {
      directQubitTicks: 10,
      controlledCallTicks: 1,
      classicalReplyBitTicks: 0,
      maximumDeadlineTicks: 2,
    },
  };
  const p = compileDistributedReadoutDeadlinePlanningArtifact(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.rows[0]?.method, 'feedback-clock');
  assert.equal(p.certificate.totalDeclaredTicks, 1);
  assert.equal(
    verifyDistributedReadoutDeadlinePlanningArtifact(r, p).status,
    'verified-distributed-readout-deadline-plan',
  );
  assert.equal(
    verifyDistributedReadoutDeadlinePlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, totalDeclaredTicks: 2 },
    }).status,
    'proof-mismatch',
  );
});

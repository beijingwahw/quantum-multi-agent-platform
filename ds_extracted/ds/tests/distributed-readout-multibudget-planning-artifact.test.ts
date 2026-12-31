import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileDistributedReadoutMultibudgetPlanningArtifact } from '../src/core/qpu/distributed-readout-multibudget-planning-artifact.js';
import { verifyDistributedReadoutMultibudgetPlanningArtifact } from '../src/core/qpu/distributed-readout-multibudget-planning-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('selected exact readout multibudget plan materializes serial pair and declared time schedule', () => {
  const r = {
    qubitsPerRegister: 8,
    pairs: 8,
    coherentPairLimit: 8,
    maximumTransmittedQubits: 48,
    maximumClassicalReplyBits: 48,
    maximumTotalControlledCalls: 3,
    maximumClockQueriesPerBatch: 3,
    epsilon: f(1, 2),
    failureTarget: f(1),
    maximumStates: 10000,
    maximumWork: 100000,
    maxRationalBits: 256,
  };

  const request = {
    optimization: r,
    directQubitTicks: 1,
    controlledCallTicks: 2,
    classicalReplyBitTicks: 1,
    maximumDeadlineTicks: 1000,
  };
  const p = compileDistributedReadoutMultibudgetPlanningArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedPlanDeadlineMet, true);
  assert.equal(p.certificate.rows.at(-1)?.pairEndExclusive, r.pairs);
  assert.equal(
    verifyDistributedReadoutMultibudgetPlanningArtifact(request, p).status,
    'verified-distributed-readout-multibudget-serial-plan',
  );
  const short = { ...request, maximumDeadlineTicks: 1 };
  assert.equal(
    compileDistributedReadoutMultibudgetPlanningArtifact(short).certificate?.admission,
    'withhold-selected-declared-plan',
  );
});

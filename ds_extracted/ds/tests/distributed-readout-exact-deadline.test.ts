import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeDistributedReadoutExactMultibudget } from '../src/research/distributed-readout-exact-multibudget.js';
import { verifyDistributedReadoutExactMultibudget } from '../src/research/distributed-readout-exact-multibudget-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('serial timing permits more expensive but faster feedback batch and verifies deadline optimum', () => {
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
  const p = optimizeDistributedReadoutExactMultibudget(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.transmittedQubits, 4);
  assert.equal(p.certificate.totalDeclaredTicks, 1);
  assert.equal(p.certificate.completeDeclaredTimeConstrainedFamilyOptimalityEstablished, true);
  assert.equal(
    verifyDistributedReadoutExactMultibudget(r, p).status,
    'verified-optimal-exact-distributed-readout-multibudget',
  );
  assert.equal(
    optimizeDistributedReadoutExactMultibudget({
      ...r,
      serialTiming: { ...r.serialTiming, maximumDeadlineTicks: 1, controlledCallTicks: 2 },
    }).status,
    'distributed-readout-multibudget-infeasible',
  );
});

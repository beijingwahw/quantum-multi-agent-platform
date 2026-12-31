import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeDistributedReadoutExactMultibudget } from '../src/research/distributed-readout-exact-multibudget.js';
import { verifyDistributedReadoutExactMultibudget } from '../src/research/distributed-readout-exact-multibudget-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('exact multiple caps constrain feedback clock and verify finite optimum', () => {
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
  const p = optimizeDistributedReadoutExactMultibudget(r);
  assert.ok(p.certificate);
  assert.ok(p.certificate.transmittedQubits <= 48);
  assert.ok(p.certificate.classicalReplyBits <= 48);
  assert.ok(p.certificate.controlledCalls <= 3);
  assert.equal(
    verifyDistributedReadoutExactMultibudget(r, p).status,
    'verified-optimal-exact-distributed-readout-multibudget',
  );
  assert.equal(
    verifyDistributedReadoutExactMultibudget(r, {
      ...p,
      certificate: { ...p.certificate, controlledCalls: p.certificate.controlledCalls + 1 },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    optimizeDistributedReadoutExactMultibudget({ ...r, maximumClassicalReplyBits: 0 }).status,
    'distributed-readout-multibudget-infeasible',
  );
});

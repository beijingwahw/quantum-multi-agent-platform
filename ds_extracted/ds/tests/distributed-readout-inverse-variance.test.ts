import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeDistributedReadoutExactMultibudget } from '../src/research/distributed-readout-exact-multibudget.js';
import { verifyDistributedReadoutExactMultibudget } from '../src/research/distributed-readout-exact-multibudget-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('mixed direct and feedback batch inverse-variance upper weighting is strictly better than pair-count weighting', () => {
  const r = {
    qubitsPerRegister: 8,
    pairs: 5,
    coherentPairLimit: 4,
    maximumTransmittedQubits: 28,
    maximumClassicalReplyBits: 20,
    maximumTotalControlledCalls: 1,
    maximumClockQueriesPerBatch: 1,
    epsilon: f(1),
    failureTarget: f(1),
    maximumStates: 10000,
    maximumWork: 100000,
    maxRationalBits: 256,
  };
  const pair = optimizeDistributedReadoutExactMultibudget(r);
  const inverse = { ...r, weighting: 'inverse-variance-upper' as const };
  const p = optimizeDistributedReadoutExactMultibudget(inverse);
  assert.ok(pair.certificate);
  assert.ok(p.certificate);
  const a = p.certificate.worstCaseVarianceUpper,
    b = pair.certificate.worstCaseVarianceUpper;
  assert.ok(
    BigInt(a.numerator) * BigInt(b.denominator) < BigInt(b.numerator) * BigInt(a.denominator),
  );
  assert.equal(
    verifyDistributedReadoutExactMultibudget(inverse, p).status,
    'verified-optimal-exact-distributed-readout-multibudget',
  );
});

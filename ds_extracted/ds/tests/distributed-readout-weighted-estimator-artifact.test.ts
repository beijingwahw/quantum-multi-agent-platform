import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileDistributedReadoutWeightedEstimatorArtifact } from '../src/core/qpu/distributed-readout-weighted-estimator-artifact.js';
import { verifyDistributedReadoutWeightedEstimatorArtifact } from '../src/core/qpu/distributed-readout-weighted-estimator-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('weighted readout artifact combines complete supplied bounded readings exactly', () => {
  const optimization = {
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
    weighting: 'inverse-variance-upper' as const,
  };
  const initial = compileDistributedReadoutWeightedEstimatorArtifact({ optimization });
  assert.ok(initial.certificate);
  const request = { optimization, readings: initial.certificate.plan.weights.map(() => f(1, 2)) };
  const p = compileDistributedReadoutWeightedEstimatorArtifact(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.plan.suppliedReadingAggregate, f(1, 2));
  assert.equal(
    verifyDistributedReadoutWeightedEstimatorArtifact(request, p).status,
    'verified-distributed-readout-weighted-estimator',
  );
  assert.throws(() =>
    compileDistributedReadoutWeightedEstimatorArtifact({ ...request, readings: [] }),
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileMonitoredSurfaceOnewayMessageArtifact } from '../src/core/qpu/monitored-surface-oneway-message-artifact.js';
import { verifyMonitoredSurfaceOnewayMessageArtifact } from '../src/core/qpu/monitored-surface-oneway-message-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('materialize exact nonlinear one-way encoder and finite decoder table', () => {
  const model = {
    vertices: 4,
    pinnedBoundary: 0,
    targetBoundary: 3,
    edges: [
      { from: 0, to: 2, observer: 'alice' as const, flipProbability: f(3, 8) },
      { from: 0, to: 1, observer: 'alice' as const, flipProbability: f(2, 8) },
      { from: 1, to: 2, observer: 'alice' as const, flipProbability: f(1, 8) },
      { from: 1, to: 3, observer: 'bob' as const, flipProbability: f(0) },
      { from: 2, to: 3, observer: 'bob' as const, flipProbability: f(3, 8) },
      { from: 0, to: 3, observer: 'bob' as const, flipProbability: f(2, 8) },
    ],
    declaredSpinSuccess: f(1),
    assumptions: 'uniform-pinned-spins-independent-bond-flips-independent-spin-phase' as const,
    maximumPopulation: 10000,
    maxRationalBits: 128,
  };
  const r = {
    arbitrary: { model, maximumBits: 1, maximumPartitions: 128, maximumPartitionWork: 100000 },
    maximumLinearSubspaces: 20,
    maximumLinearAggregatePopulation: 100000,
  };

  const request = { comparison: r, maximumDecoderRows: 100 };
  const p = compileMonitoredSurfaceOnewayMessageArtifact(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.maximumPhaseSuccess, f(393, 512));
  assert.deepEqual(p.certificate.phaseSuccessGap, f(9, 512));
  assert.deepEqual(p.certificate.plan.aliceWordToMessage, [0, 0, 0, 1, 0, 0, 1, 0]);
  assert.equal(
    verifyMonitoredSurfaceOnewayMessageArtifact(request, p).status,
    'verified-monitored-oneway-message-artifact',
  );
  assert.equal(
    verifyMonitoredSurfaceOnewayMessageArtifact(request, {
      ...p,
      certificate: { ...p.certificate, artifactDigest: 'tampered' },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    compileMonitoredSurfaceOnewayMessageArtifact({ ...request, maximumDecoderRows: 1 }).status,
    'monitored-oneway-core-table-cap-withheld',
  );
});

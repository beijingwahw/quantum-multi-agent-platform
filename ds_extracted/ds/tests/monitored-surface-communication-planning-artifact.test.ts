import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileMonitoredSurfaceCommunicationPlanningArtifact } from '../src/core/qpu/monitored-surface-communication-planning-artifact.js';
import { verifyMonitoredSurfaceCommunicationPlanningArtifact } from '../src/core/qpu/monitored-surface-communication-planning-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('verified public layout communication plan materializes parity and phase decoder lookup', () => {
  const model = {
    vertices: 3,
    pinnedBoundary: 0,
    targetBoundary: 2,
    edges: [
      { from: 0, to: 1, observer: 'alice' as const, flipProbability: f(0) },
      { from: 1, to: 2, observer: 'alice' as const, flipProbability: f(0) },
      { from: 0, to: 2, observer: 'bob' as const, flipProbability: f(1, 2) },
    ],
    declaredSpinSuccess: f(1),
    assumptions: 'uniform-pinned-spins-independent-bond-flips-independent-spin-phase' as const,
    maximumPopulation: 100,
    maxRationalBits: 128,
  };
  const r = {
    layouts: [
      { id: 'intact', probability: f(1, 2), model },
      { id: 'collapsed', probability: f(1, 2), model: { ...model, declaredSpinSuccess: f(1, 2) } },
    ],
    maximumBits: 1,
    maximumSubspacesPerLayout: 10,
    maximumPopulationPerLayout: 1000,
    maximumAggregatePopulation: 2000,
    targetFidelity: f(3, 4),
    maxRationalBits: 128,
  };

  const request = { model: r, maximumDecoderRows: 100 };
  const p = compileMonitoredSurfaceCommunicationPlanningArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.minimumBits, 1);
  assert.deepEqual(
    p.certificate.plan?.layouts.map((x) => x.aliceParityMasks),
    [[[0, 1]], [[0, 1]]],
  );
  assert.equal(
    verifyMonitoredSurfaceCommunicationPlanningArtifact(request, p).status,
    'verified-monitored-communication-planning-artifact',
  );
  assert.equal(
    verifyMonitoredSurfaceCommunicationPlanningArtifact(request, {
      ...p,
      certificate: { ...p.certificate, minimumBits: 0 },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    compileMonitoredSurfaceCommunicationPlanningArtifact({ ...request, maximumDecoderRows: 1 })
      .status,
    'monitored-communication-core-table-cap-withheld',
  );
});

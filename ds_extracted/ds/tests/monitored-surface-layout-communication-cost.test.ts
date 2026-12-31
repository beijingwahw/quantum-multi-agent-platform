import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMonitoredSurfaceLayoutCommunicationCost } from '../src/research/monitored-surface-layout-communication-cost.js';
import { verifyMonitoredSurfaceLayoutCommunicationCost } from '../src/research/monitored-surface-layout-communication-cost-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('weighted public layout product curve reaches 3/4 at one bit', () => {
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
  const p = certifyMonitoredSurfaceLayoutCommunicationCost(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.minimumBits, 1);
  assert.deepEqual(
    p.certificate.curve.map((x) => x.layoutAveragedFidelity),
    [f(3, 8), f(3, 4)],
  );
  assert.equal(
    verifyMonitoredSurfaceLayoutCommunicationCost(r, p).status,
    'verified-monitored-layout-linear-communication-cost',
  );
  assert.equal(
    verifyMonitoredSurfaceLayoutCommunicationCost(r, {
      ...p,
      certificate: { ...p.certificate, minimumBits: 0 },
    }).status,
    'proof-mismatch',
  );
});

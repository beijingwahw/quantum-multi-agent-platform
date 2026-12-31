import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMonitoredSurfaceOrientationCommunicationSelection } from '../src/research/monitored-surface-orientation-communication-selection.js';
import { verifyMonitoredSurfaceOrientationCommunicationSelection } from '../src/research/monitored-surface-orientation-communication-selection-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('finite public-layout models reverse preference under common bit budget versus common target', () => {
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
  const a = {
    layouts: [{ id: 'A', probability: f(1), model }],
    maximumBits: 1,
    maximumSubspacesPerLayout: 10,
    maximumPopulationPerLayout: 1000,
    maximumAggregatePopulation: 1000,
    targetFidelity: f(3, 4),
    maxRationalBits: 128,
  };
  const r = {
    orientations: [
      { id: 'A', layoutModel: a },
      {
        id: 'B',
        layoutModel: {
          ...a,
          layouts: [
            {
              id: 'B',
              probability: f(1),
              model: {
                ...model,
                declaredSpinSuccess: f(3, 4),
                edges: model.edges.map((e) =>
                  e.observer === 'bob' ? { ...e, flipProbability: f(0) } : e,
                ),
              },
            },
          ],
        },
      },
    ],
    sharedBitBudget: 1,
    maximumAggregatePopulation: 2000,
    maxRationalBits: 128,
  };
  const p = certifyMonitoredSurfaceOrientationCommunicationSelection(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.bestFidelityOrientationIds, ['A']);
  assert.deepEqual(p.certificate.leastCostOrientationIds, ['B']);
  assert.equal(p.certificate.strictBudgetTargetPreferenceReversal, true);
  assert.equal(
    verifyMonitoredSurfaceOrientationCommunicationSelection(r, p).status,
    'verified-monitored-orientation-linear-communication-selection',
  );
  assert.equal(
    verifyMonitoredSurfaceOrientationCommunicationSelection(r, {
      ...p,
      certificate: { ...p.certificate, strictBudgetTargetPreferenceReversal: false },
    }).status,
    'proof-mismatch',
  );
});

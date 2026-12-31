import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMonitoredSurfaceLinearVersusOneway } from '../src/research/monitored-surface-linear-versus-oneway.js';
import { verifyMonitoredSurfaceLinearVersusOneway } from '../src/research/monitored-surface-linear-versus-oneway-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complete matched finite protocol populations certify strict 9/512 nonlinear one-way gap', () => {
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
  const p = certifyMonitoredSurfaceLinearVersusOneway(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.arbitraryMaximumPhaseSuccess, f(393, 512));
  assert.deepEqual(p.certificate.linearMaximumPhaseSuccess, f(3, 4));
  assert.deepEqual(p.certificate.phaseSuccessGap, f(9, 512));
  assert.equal(p.certificate.strictNonlinearAdvantageForDeclaredModel, true);
  assert.equal(
    verifyMonitoredSurfaceLinearVersusOneway(r, p).status,
    'verified-matched-monitored-linear-versus-oneway',
  );
  assert.equal(
    verifyMonitoredSurfaceLinearVersusOneway(r, {
      ...p,
      certificate: { ...p.certificate, phaseSuccessGap: f(0) },
    }).status,
    'proof-mismatch',
  );
});

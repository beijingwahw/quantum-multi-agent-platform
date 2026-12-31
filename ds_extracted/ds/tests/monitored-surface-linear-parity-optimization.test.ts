import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeMonitoredSurfaceLinearParity } from '../src/research/monitored-surface-linear-parity-optimization.js';
import { verifyMonitoredSurfaceLinearParity } from '../src/research/monitored-surface-linear-parity-optimization-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complete linear one-bit menu discovers path parity and rejects missing row-space certificate', () => {
  const r = {
    model: {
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
    },
    maximumBits: 1,
    maximumSubspaces: 10,
    maximumAggregatePopulation: 1000,
  };
  const p = optimizeMonitoredSurfaceLinearParity(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.rows.length, 4);
  assert.deepEqual(p.certificate.selectedParityMasks, [[0, 1]]);
  assert.deepEqual(p.certificate.maximumPhaseSuccess, f(1));
  assert.equal(
    verifyMonitoredSurfaceLinearParity(r, p).status,
    'verified-optimal-monitored-surface-linear-parity-protocol',
  );
  assert.equal(
    verifyMonitoredSurfaceLinearParity(r, {
      ...p,
      certificate: { ...p.certificate, rows: p.certificate.rows.slice(1) },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    optimizeMonitoredSurfaceLinearParity({ ...r, maximumSubspaces: 3 }).status,
    'monitored-linear-subspace-population-withheld',
  );
});

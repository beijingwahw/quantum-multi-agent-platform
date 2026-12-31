import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeMonitoredSurfaceOnewayMessages } from '../src/research/monitored-surface-oneway-message-optimization.js';
import { verifyMonitoredSurfaceOnewayMessages } from '../src/research/monitored-surface-oneway-message-optimization-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complete arbitrary one-bit four-word partition census contains eight unlabeled maps and finds path parity', () => {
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
    maximumPartitions: 10,
    maximumPartitionWork: 1000,
  };
  const p = optimizeMonitoredSurfaceOnewayMessages(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.rows.length, 8);
  assert.deepEqual(p.certificate.selectedAliceWordToMessage, [0, 1, 1, 0]);
  assert.deepEqual(p.certificate.maximumPhaseSuccess, f(1));
  assert.equal(
    verifyMonitoredSurfaceOnewayMessages(r, p).status,
    'verified-optimal-monitored-finite-oneway-message-protocol',
  );
  assert.equal(
    verifyMonitoredSurfaceOnewayMessages(r, {
      ...p,
      certificate: { ...p.certificate, rows: p.certificate.rows.slice(1) },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    optimizeMonitoredSurfaceOnewayMessages({ ...r, maximumPartitions: 7 }).status,
    'monitored-oneway-partition-work-withheld',
  );
});

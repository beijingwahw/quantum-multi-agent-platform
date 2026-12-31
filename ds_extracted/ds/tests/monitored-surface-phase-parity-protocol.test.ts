import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyMonitoredSurfacePhaseParityProtocol } from '../src/research/monitored-surface-phase-parity-protocol.js';
import { verifyMonitoredSurfacePhaseParityProtocol } from '../src/research/monitored-surface-phase-parity-protocol-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('one exact measured path parity restores declared boundary phase, independently of spin ceiling', () => {
  const r = {
    vertices: 3,
    pinnedBoundary: 0,
    targetBoundary: 2,
    edges: [
      { from: 0, to: 1, observer: 'alice' as const, flipProbability: f(0) },
      { from: 1, to: 2, observer: 'alice' as const, flipProbability: f(0) },
      { from: 0, to: 2, observer: 'bob' as const, flipProbability: f(1, 2) },
    ],
    aliceParityMasks: [[0, 1]],
    declaredSpinSuccess: f(1),
    assumptions: 'uniform-pinned-spins-independent-bond-flips-independent-spin-phase' as const,
    maximumPopulation: 100,
    maxRationalBits: 128,
  };
  const p = certifyMonitoredSurfacePhaseParityProtocol(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.phaseSuccess, f(1));
  assert.deepEqual(p.certificate.conditionalModelBellFidelity, f(1));
  assert.equal(
    verifyMonitoredSurfacePhaseParityProtocol(r, p).status,
    'verified-monitored-phase-parity-protocol',
  );
  const noMessage = { ...r, aliceParityMasks: [] };
  assert.deepEqual(
    certifyMonitoredSurfacePhaseParityProtocol(noMessage).certificate?.phaseSuccess,
    f(1, 2),
  );
  const collapsed = { ...r, declaredSpinSuccess: f(1, 2) };
  assert.deepEqual(
    certifyMonitoredSurfacePhaseParityProtocol(collapsed).certificate?.conditionalModelBellFidelity,
    f(1, 2),
  );
  assert.equal(
    verifyMonitoredSurfacePhaseParityProtocol(r, {
      ...p,
      certificate: { ...p.certificate, phaseSuccess: f(1, 2) },
    }).status,
    'proof-mismatch',
  );
});

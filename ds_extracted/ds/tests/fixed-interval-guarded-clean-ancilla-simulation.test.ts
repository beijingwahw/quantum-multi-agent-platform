import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateFixedIntervalGuardedCleanAncillaSweep } from '../src/research/fixed-interval-guarded-clean-ancilla-simulation.js';
const r = {
  resources: ['a'],
  tasks: Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 1,
    eligible: [{ resource: 'a', value: i }],
  })),
  order: [3, 0, 2, 1],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
  maxCleanAncillas: 2,
  maxGateReplayWork: 1000,
  maxMatrixWork: 100000,
};
test('all 16 logical data columns match direct guarded operator and clean ancilla sector exactly restored', () => {
  const p = simulateFixedIntervalGuardedCleanAncillaSweep(r);
  assert.equal(p.status, 'verified-numerical-unitary');
  assert.equal(p.certificate?.columns, 16);
  assert.equal(p.certificate.maxAncillaLeakage, 0);
  assert.ok(p.certificate.maxAmplitudeError < 1e-12);
  assert.equal(p.certificate.cleanAncillas, 2);
  assert.equal(
    simulateFixedIntervalGuardedCleanAncillaSweep({ ...r, maxMatrixWork: 1 }).status,
    'matrix-budget-exhausted',
  );
});

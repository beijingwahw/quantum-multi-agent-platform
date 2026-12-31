import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateFixedIntervalGuardedCliffordT } from '../src/research/fixed-interval-guarded-clifford-t-simulation.js';
const r = {
  resources: ['a'],
  tasks: Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 1,
    eligible: [{ resource: 'a', value: i }],
  })),
  order: [3, 1, 2, 0],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
  maxCleanAncillas: 2,
  maxGateReplayWork: 1000,
  maxCliffordTGates: 1000,
  maxMatrixWork: 1000000,
};
test('complete 16-column Clifford T expansion reproduces exact direct guard phase and clean ancilla interface', () => {
  const p = simulateFixedIntervalGuardedCliffordT(r);
  assert.equal(p.status, 'verified-numerical-unitary');
  assert.equal(p.certificate?.columns, 16);
  assert.ok(p.certificate.maxAmplitudeError < 1e-12);
  assert.ok(p.certificate.maxAncillaLeakage < 1e-24);
  assert.equal(p.certificate.resources.tCount, 120);
  assert.equal(
    simulateFixedIntervalGuardedCliffordT({ ...r, maxMatrixWork: 1 }).status,
    'matrix-budget-exhausted',
  );
});
test('isolated vertex global phase is included in complete complex operator check', () => {
  const p = simulateFixedIntervalGuardedCliffordT({
    ...r,
    tasks: [{ id: 'a', start: 0, end: 1, eligible: [{ resource: 'a', value: 1 }] }],
    order: [0],
    maxCleanAncillas: 0,
  });
  assert.equal(p.status, 'verified-numerical-unitary');
  assert.equal(p.certificate?.globalPhasePiOver8Units, -2);
  assert.ok(p.certificate.maxAmplitudeError < 1e-12);
});

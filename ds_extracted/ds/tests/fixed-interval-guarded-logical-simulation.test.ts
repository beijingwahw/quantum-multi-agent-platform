import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateFixedIntervalGuardedLogicalSweep } from '../src/research/fixed-interval-guarded-logical-simulation.js';
const r = {
  resources: ['a'],
  tasks: Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 1,
    eligible: [{ resource: 'a', value: i }],
  })),
  order: [3, 1, 0, 2],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
  maxGateReplayWork: 1000,
  maxMatrixWork: 100000,
};
test('complete 16-column native logical circuit matches direct guarded X including relative phases on invalid inputs', () => {
  const p = simulateFixedIntervalGuardedLogicalSweep(r);
  assert.equal(p.status, 'verified-numerical-unitary');
  assert.equal(p.certificate?.columns, 16);
  assert.ok(p.certificate.maxAmplitudeError < 1e-12);
  assert.equal(p.certificate.resources.cx, '32');
  assert.equal(
    simulateFixedIntervalGuardedLogicalSweep({ ...r, maxMatrixWork: 1 }).status,
    'matrix-budget-exhausted',
  );
});
test('isolated and heterogeneous conflict vertices also match as complete complex operators', () => {
  const tasks = [
    {
      id: 'A',
      start: 0,
      end: 2,
      eligible: [
        { resource: 'a', value: 4 },
        { resource: 'b', value: 3 },
      ],
    },
    { id: 'B', start: 1, end: 3, eligible: [{ resource: 'a', value: 5 }] },
    { id: 'C', start: 3, end: 4, eligible: [{ resource: 'b', value: 1 }] },
  ];
  const p = simulateFixedIntervalGuardedLogicalSweep({ ...r, resources: ['a', 'b'], tasks });
  assert.equal(p.status, 'verified-numerical-unitary');
  assert.ok(p.certificate.maxNormError < 1e-12);
});

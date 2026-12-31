import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGuardedLogicalSweep } from '../src/research/fixed-interval-guarded-logical-compile.js';
const r = {
  resources: ['a'],
  tasks: [
    { id: 'A', start: 0, end: 3, eligible: [{ resource: 'a', value: 4 }] },
    { id: 'B', start: 1, end: 3, eligible: [{ resource: 'a', value: 7 }] },
    { id: 'C', start: 3, end: 4, eligible: [{ resource: 'a', value: 1 }] },
  ],
  order: [0, 1, 2],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
};
test('guarded Gray parity compilation charges exact H CX Rz counts, retains exact rotation angles and no ancilla assumption', () => {
  const p = compileFixedIntervalGuardedLogicalSweep(r);
  assert.equal(p.status, 'compiled-exact');
  assert.deepEqual(p.certificate?.resources, {
    h: '6',
    cx: '4',
    rz: '5',
    total: '15',
    uncancelledParityCx: '4',
    maxControls: 1,
    ancillas: 0,
  });
  assert.deepEqual(p.certificate?.segments[0]?.gates, [
    { kind: 'h', target: 0 },
    { kind: 'rz', target: 0, anglePiDenominator: '4' },
    { kind: 'cx', control: 1, target: 0 },
    { kind: 'rz', target: 0, anglePiDenominator: '4' },
    { kind: 'cx', control: 1, target: 0 },
    { kind: 'h', target: 0 },
  ]);
  assert.equal(
    compileFixedIntervalGuardedLogicalSweep({ ...r, maxLogicalGates: 14 }).status,
    'logical-gate-budget-exhausted',
  );
});
test('cyclic reflected Gray sequence reduces uncancelled parity CNOT count at degree three', () => {
  const tasks = Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 1,
    eligible: [{ resource: 'a', value: i }],
  }));
  const p = compileFixedIntervalGuardedLogicalSweep({ ...r, tasks, order: [0, 1, 2, 3] });
  assert.deepEqual(p.certificate?.resources, {
    h: '8',
    cx: '32',
    rz: '32',
    total: '72',
    uncancelledParityCx: '96',
    maxControls: 3,
    ancillas: 0,
  });
});

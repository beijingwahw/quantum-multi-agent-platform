import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGuardedCleanAncillaSweep } from '../src/research/fixed-interval-guarded-clean-ancilla-compile.js';
const r = {
  resources: ['a'],
  tasks: Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 1,
    eligible: [{ resource: 'a', value: i }],
  })),
  order: [0, 1, 2, 3],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
  maxCleanAncillas: 2,
};
test('clean conjunction chain charges reusable ancillas and exact Clifford-angle logical operations', () => {
  const p = compileFixedIntervalGuardedCleanAncillaSweep(r);
  assert.equal(p.status, 'compiled-exact');
  assert.equal(p.certificate?.cleanAncillas, 2);
  assert.deepEqual(p.certificate?.resources, {
    h: 8,
    x: 24,
    cx: 8,
    ccx: 16,
    quarterRz: 8,
    halfRz: 0,
    total: 64,
  });
  assert.equal(
    compileFixedIntervalGuardedCleanAncillaSweep({ ...r, maxCleanAncillas: 1 }).status,
    'clean-ancilla-budget-exhausted',
  );
  assert.equal(
    compileFixedIntervalGuardedCleanAncillaSweep({ ...r, maxLogicalGates: 63 }).status,
    'logical-gate-budget-exhausted',
  );
});
test('single-neighbor and isolated rotations lower without clean ancilla allocation', () => {
  const tasks = [
    { id: 'a', start: 0, end: 2, eligible: [{ resource: 'a', value: 1 }] },
    { id: 'b', start: 1, end: 3, eligible: [{ resource: 'a', value: 2 }] },
    { id: 'c', start: 3, end: 4, eligible: [{ resource: 'a', value: 3 }] },
  ];
  const p = compileFixedIntervalGuardedCleanAncillaSweep({
    ...r,
    tasks,
    order: [0, 1, 2],
    maxCleanAncillas: 0,
  });
  assert.equal(p.certificate?.cleanAncillas, 0);
  assert.deepEqual(p.certificate?.resources, {
    h: 6,
    x: 4,
    cx: 4,
    ccx: 0,
    quarterRz: 4,
    halfRz: 1,
    total: 19,
  });
});

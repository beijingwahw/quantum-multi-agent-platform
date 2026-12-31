import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGuardedCliffordT } from '../src/research/fixed-interval-guarded-clifford-t-compile.js';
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
  maxGateReplayWork: 1000,
  maxCliffordTGates: 1000,
};
test('clean-ancilla degree-three guard expands into exact 120 T-type gates and 104 CX with no relative-phase substitution', () => {
  const p = compileFixedIntervalGuardedCliffordT(r);
  assert.equal(p.status, 'compiled-exact');
  assert.deepEqual(p.certificate?.resources, {
    h: 40,
    x: 24,
    cx: 104,
    s: 0,
    sdg: 0,
    t: 68,
    tdg: 52,
    tCount: 120,
    total: 288,
  });
  assert.equal(p.certificate.globalPhasePiOver8Units, 0);
  assert.equal(
    compileFixedIntervalGuardedCliffordT({ ...r, maxCliffordTGates: 287 }).status,
    'clifford-t-gate-budget-exhausted',
  );
});
test('isolated guarded rotation uses S and tracks global phase rather than inventing T demand', () => {
  const tasks = [{ id: 'a', start: 0, end: 1, eligible: [{ resource: 'a', value: 1 }] }];
  const p = compileFixedIntervalGuardedCliffordT({ ...r, tasks, order: [0], maxCleanAncillas: 0 });
  assert.equal(p.certificate?.resources.tCount, 0);
  assert.equal(p.certificate?.resources.s, 1);
  assert.equal(p.certificate?.globalPhasePiOver8Units, -2);
});

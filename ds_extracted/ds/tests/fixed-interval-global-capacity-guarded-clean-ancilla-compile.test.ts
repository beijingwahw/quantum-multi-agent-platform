import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep } from '../src/research/fixed-interval-global-capacity-guarded-clean-ancilla-compile.js';
const r = {
  resources: ['0', '1', '2'],
  tasks: Array.from({ length: 3 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 2,
    eligible: [{ resource: String(i), value: i + 1 }],
  })),
  maxConcurrent: 2,
  maxPairChecks: 1000,
  maxConflicts: 1000,
  maxExpandedVariables: 20,
  maxExpandedTerms: 1000,
  maxBuildWork: 10000,
  maxBaseReplayWork: 1000,
  maxPolynomialReplayWork: 1000,
  maxStates: 1000,
  maxTransitions: 1000,
  order: [1, 2, 0],
  maxSweepWork: 100000,
  maxTruthWork: 100000,
  maxLogicalGates: 1000,
  maxCleanAncillas: 2,
};
test('global cap-two complement predicate uses one clean ancilla and only exact Clifford-angle controlled rotations', () => {
  const p = compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(r);
  assert.equal(p.status, 'compiled-exact');
  assert.equal(p.certificate?.cleanAncillas, 1);
  assert.deepEqual(p.certificate?.resources, {
    h: 6,
    x: 6,
    cx: 6,
    ccx: 6,
    quarterRz: 6,
    halfRz: 0,
    total: 30,
  });
  assert.ok(
    p.certificate.segments.every(
      (s) => s.complement && s.patterns.length === 1 && s.patterns[0] === 3,
    ),
  );
  assert.equal(
    compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep({ ...r, maxCleanAncillas: 0 })
      .status,
    'clean-ancilla-budget-exhausted',
  );
  assert.equal(
    compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep({ ...r, maxConcurrent: 0 })
      .certificate?.resources.total,
    0,
  );
});
test('degree-three all-zero or higher-order predicate uses reusable conjunction scratch and charges exact cap', () => {
  const tasks = Array.from({ length: 4 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 2,
    eligible: [{ resource: String(i), value: i + 1 }],
  }));
  const p = compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep({
    ...r,
    resources: ['0', '1', '2', '3'],
    tasks,
    order: [0, 1, 2, 3],
    maxConcurrent: 3,
  });
  assert.equal(p.certificate?.cleanAncillas, 2);
  assert.ok(p.certificate?.segments.every((s) => s.complement && s.patterns[0] === 7));
  assert.equal(p.certificate?.resources.ccx, 24);
});

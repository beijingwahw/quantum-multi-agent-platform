import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGlobalCapacityGuardedCliffordT } from '../src/research/fixed-interval-global-capacity-guarded-clifford-t-compile.js';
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
  maxPredicateReplayWork: 10000,
  maxCliffordTGates: 1000,
};
test('global clean predicate exactly expands to 48 T-type gates, 42 CX and one reusable ancilla', () => {
  const p = compileFixedIntervalGlobalCapacityGuardedCliffordT(r);
  assert.equal(p.status, 'compiled-exact');
  assert.equal(p.certificate?.cleanAncillas, 1);
  assert.deepEqual(p.certificate?.resources, {
    h: 18,
    x: 6,
    cx: 42,
    s: 0,
    sdg: 0,
    t: 27,
    tdg: 21,
    tCount: 48,
    total: 114,
  });
  assert.equal(p.certificate.globalPhasePiOver8Units, 0);
  assert.equal(
    compileFixedIntervalGlobalCapacityGuardedCliffordT({ ...r, maxCliffordTGates: 113 }).status,
    'clifford-t-gate-budget-exhausted',
  );
});

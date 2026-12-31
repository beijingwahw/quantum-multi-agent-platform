import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGlobalCapacityGuardedLogicalSweep } from '../src/research/fixed-interval-global-capacity-guarded-logical-compile.js';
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
  maxWalshWork: 100000,
  maxLogicalGates: 1000,
};
test('cap-two-only guard has exact Boolean Walsh coefficients and bounded signed-angle logical circuit', () => {
  const p = compileFixedIntervalGlobalCapacityGuardedLogicalSweep(r);
  assert.equal(p.status, 'compiled-exact');
  assert.deepEqual(p.certificate?.segments[0]?.walshNumerators, ['3', '1', '1', '-1']);
  assert.deepEqual(p.certificate?.resources, { h: 6, cx: 12, rz: 12, total: 30, ancillas: 0 });
  assert.ok(
    p.certificate.segments[0].gates.some(
      (x) => x.kind === 'rz' && x.anglePiNumerator === '-1' && x.anglePiDenominator === '8',
    ),
  );
  assert.equal(
    compileFixedIntervalGlobalCapacityGuardedLogicalSweep({ ...r, maxWalshWork: 1 }).status,
    'walsh-work-budget-exhausted',
  );
  assert.equal(
    compileFixedIntervalGlobalCapacityGuardedLogicalSweep({ ...r, maxLogicalGates: 29 }).status,
    'logical-gate-budget-exhausted',
  );
});
test('zero global capacity compiles every guarded rotation to exact identity', () => {
  const p = compileFixedIntervalGlobalCapacityGuardedLogicalSweep({ ...r, maxConcurrent: 0 });
  assert.equal(p.certificate?.resources.total, 0);
  assert.ok(p.certificate?.segments.every((s) => s.walshNumerators.every((v) => v === '0')));
});

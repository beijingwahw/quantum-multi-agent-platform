import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateFixedIntervalGlobalCapacityGuardedCliffordT } from '../src/research/fixed-interval-global-capacity-guarded-clifford-t-simulation.js';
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
  maxMatrixWork: 100000,
};
test('complete cap-two global guarded exact Clifford T circuit verifies all clean data-input columns', () => {
  const p = simulateFixedIntervalGlobalCapacityGuardedCliffordT(r);
  assert.equal(p.status, 'verified-numerical-unitary');
  assert.equal(p.certificate?.columns, 8);
  assert.ok(p.certificate.maxAmplitudeError < 1e-12);
  assert.ok(p.certificate.maxAncillaLeakage < 1e-24);
  assert.equal(p.certificate.resources.tCount, 48);
  const zero = simulateFixedIntervalGlobalCapacityGuardedCliffordT({ ...r, maxConcurrent: 0 });
  assert.equal(zero.certificate?.resources.total, 0);
  assert.equal(zero.certificate?.maxAmplitudeError, 0);
  assert.equal(
    simulateFixedIntervalGlobalCapacityGuardedCliffordT({ ...r, maxMatrixWork: 1 }).status,
    'matrix-budget-exhausted',
  );
});

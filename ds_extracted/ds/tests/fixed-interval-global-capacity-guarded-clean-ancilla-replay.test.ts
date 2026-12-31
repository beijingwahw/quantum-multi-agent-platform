import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep } from '../src/research/fixed-interval-global-capacity-guarded-clean-ancilla-compile.js';
import { verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep } from '../src/research/fixed-interval-global-capacity-guarded-clean-ancilla-replay.js';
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
test('independent actual reversible truth-table replay proves clean higher-order predicate and exact phase', () => {
  const p = compileFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(r),
    v = verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(r, p, 10000);
  assert.equal(v.status, 'verified-exact-logical');
  assert.equal(v.certificate?.ancillasRestored, true);
  assert.equal(v.certificate?.logicalGateCount, 30);
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  const s = bad.certificate.segments[0]!;
  s.gates[0] = { kind: 'x', target: 0 };
  s.gates[s.gates.length - 1] = { kind: 'x', target: 0 };
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(r, bad, 10000).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedCleanAncillaSweep(r, p, 1).status,
    'predicate-replay-work-exhausted',
  );
});

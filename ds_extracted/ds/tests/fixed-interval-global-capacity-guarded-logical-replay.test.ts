import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGlobalCapacityGuardedLogicalSweep } from '../src/research/fixed-interval-global-capacity-guarded-logical-compile.js';
import { verifyFixedIntervalGlobalCapacityGuardedLogicalSweep } from '../src/research/fixed-interval-global-capacity-guarded-logical-replay.js';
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
test('independent inverse character census proves global guard truth table and every signed logical angle', () => {
  const p = compileFixedIntervalGlobalCapacityGuardedLogicalSweep(r);
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(r, p, 1000).status,
    'verified-exact-logical',
  );
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(r, p, 1).status,
    'logical-replay-work-exhausted',
  );
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  bad.certificate.segments[0]!.walshNumerators[3] = '1';
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(r, bad, 1000).status,
    'proof-mismatch',
  );
  const gate = structuredClone(p);
  if (gate.certificate === null) throw new Error('missing fixture');
  gate.certificate.segments[0]!.gates[1] = {
    kind: 'rz',
    target: 1,
    anglePiNumerator: '2',
    anglePiDenominator: '8',
  };
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(r, gate, 1000).status,
    'proof-mismatch',
  );
});

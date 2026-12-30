import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleFixedIntervalGlobalCapacityGuardedCliffordT } from '../src/research/fixed-interval-global-capacity-guarded-clifford-t-schedule.js';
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
  maxScheduledGates: 1000,
  maxTimelineTicks: 10000,
  durations: { h: 1, x: 1, s: 1, sdg: 1, cx: 2, t: 3, tdg: 3 },
};
test('actual higher-order clean predicate Clifford T artifact uses shared wire scheduler and complete typed magic demands', () => {
  const p = scheduleFixedIntervalGlobalCapacityGuardedCliffordT(r);
  assert.equal(p.status, 'scheduled-exact');
  assert.equal(p.certificate?.rows.length, 114);
  assert.equal(p.certificate.logicalQubits, 4);
  assert.equal(
    p.certificate.magicDemand.reduce((s, x) => s + x.t, 0),
    27,
  );
  assert.equal(
    p.certificate.magicDemand.reduce((s, x) => s + x.tdg, 0),
    21,
  );
  assert.ok(BigInt(p.certificate.makespanTicks) < BigInt(p.certificate.serialTicks));
});

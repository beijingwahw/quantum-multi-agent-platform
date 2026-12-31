import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleFixedIntervalGlobalCapacityGuardedCliffordT } from '../src/research/fixed-interval-global-capacity-guarded-clifford-t-schedule.js';
import { verifyFixedIntervalGlobalCapacityGuardedCliffordTSchedule } from '../src/research/fixed-interval-global-capacity-guarded-clifford-t-schedule-replay.js';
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
test('higher-order actual gate DAG independently replays 48 T-type demands and rejects forged schedule', () => {
  const p = scheduleFixedIntervalGlobalCapacityGuardedCliffordT(r),
    v = verifyFixedIntervalGlobalCapacityGuardedCliffordTSchedule(r, p, 1000);
  assert.equal(v.status, 'verified-exact-schedule');
  assert.equal(v.certificate?.tCount, 48);
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedCliffordTSchedule(r, p, 1).status,
    'gate-replay-work-exhausted',
  );
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  bad.certificate.magicDemand[0]!.tdg++;
  assert.equal(
    verifyFixedIntervalGlobalCapacityGuardedCliffordTSchedule(r, bad, 1000).status,
    'proof-mismatch',
  );
});

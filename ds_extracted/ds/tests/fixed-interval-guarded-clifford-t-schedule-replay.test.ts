import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleFixedIntervalGuardedCliffordT } from '../src/research/fixed-interval-guarded-clifford-t-schedule.js';
import { verifyFixedIntervalGuardedCliffordTSchedule } from '../src/research/fixed-interval-guarded-clifford-t-schedule-replay.js';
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
  maxScheduledGates: 1000,
  maxTimelineTicks: 10000,
  durations: { h: 1, x: 1, s: 1, sdg: 1, cx: 2, t: 3, tdg: 3 },
};
test('independent original gate timing replay rejects forged typed magic demand and noncritical start', () => {
  const p = scheduleFixedIntervalGuardedCliffordT(r),
    v = verifyFixedIntervalGuardedCliffordTSchedule(r, p, 1000);
  assert.equal(v.status, 'verified-exact-schedule');
  assert.equal(v.certificate?.tCount, 120);
  assert.equal(
    verifyFixedIntervalGuardedCliffordTSchedule(r, p, 1).status,
    'gate-replay-work-exhausted',
  );
  const late = structuredClone(p);
  if (late.certificate === null) throw new Error('missing fixture');
  late.certificate.rows[3]!.start++;
  assert.equal(verifyFixedIntervalGuardedCliffordTSchedule(r, late, 1000).status, 'proof-mismatch');
  const wrong = structuredClone(p);
  if (wrong.certificate === null) throw new Error('missing fixture');
  wrong.certificate.magicDemand[0]!.t++;
  assert.equal(
    verifyFixedIntervalGuardedCliffordTSchedule(r, wrong, 1000).status,
    'proof-mismatch',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleFixedIntervalGuardedCliffordT } from '../src/research/fixed-interval-guarded-clifford-t-schedule.js';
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
test('actual exact logical circuit wire DAG schedules all 288 gates and reconciles typed T demands', () => {
  const p = scheduleFixedIntervalGuardedCliffordT(r);
  assert.equal(p.status, 'scheduled-exact');
  const c = p.certificate;
  assert.equal(c.rows.length, 288);
  assert.equal(c.logicalQubits, 6);
  assert.equal(
    c.magicDemand.reduce((s, x) => s + x.t, 0),
    68,
  );
  assert.equal(
    c.magicDemand.reduce((s, x) => s + x.tdg, 0),
    52,
  );
  assert.ok(BigInt(c.makespanTicks) < BigInt(c.serialTicks));
  for (const row of c.rows)
    for (const i of row.predecessors) assert.ok(c.rows[i]!.end <= row.start);
  assert.equal(
    scheduleFixedIntervalGuardedCliffordT({ ...r, maxTimelineTicks: 1 }).status,
    'schedule-timeline-budget-exhausted',
  );
});

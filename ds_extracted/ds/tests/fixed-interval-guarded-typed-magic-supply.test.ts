import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectFixedIntervalGuardedTypedMagicSupply } from '../src/research/fixed-interval-guarded-typed-magic-supply.js';
const schedule = {
  resources: ['a'],
  tasks: [
    { id: 'a', start: 0, end: 2, eligible: [{ resource: 'a', value: 1 }] },
    { id: 'b', start: 1, end: 3, eligible: [{ resource: 'a', value: 2 }] },
  ],
  order: [0, 1],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxLogicalGates: 1000,
  maxCleanAncillas: 0,
  maxGateReplayWork: 1000,
  maxCliffordTGates: 1000,
  maxScheduledGates: 1000,
  maxTimelineTicks: 10000,
  durations: { h: 1, x: 1, s: 1, sdg: 1, cx: 2, t: 3, tdg: 3 },
};
const supply = {
  firstReleaseTick: 0,
  periodTicks: 1,
  bufferCapacity: 10,
  initialStored: 0,
  physicalQubitsPerFactory: 100,
  maxFactories: 4,
};
const r = {
  schedule,
  maxScheduleReplayGates: 1000,
  tSupply: supply,
  tdgSupply: supply,
  maxFactoryPhysicalQubits: 1000,
};
test('actual typed demand separately certifies minimum declared factory cohorts and exact footprint cap', () => {
  const p = selectFixedIntervalGuardedTypedMagicSupply(r);
  assert.equal(p.status, 'minimum-declared-typed-cohorts');
  assert.deepEqual(
    p.certificate?.pools.map((x) => x.requiredStates),
    [2, 2],
  );
  assert.deepEqual(
    p.certificate?.pools.map((x) => x.selected?.factories),
    [1, 1],
  );
  assert.equal(p.certificate?.totalFactoryPhysicalQubits, '200');
  assert.equal(
    selectFixedIntervalGuardedTypedMagicSupply({ ...r, maxFactoryPhysicalQubits: 199 }).status,
    'factory-footprint-cap-exceeded',
  );
  assert.equal(
    selectFixedIntervalGuardedTypedMagicSupply({
      ...r,
      tdgSupply: { ...supply, firstReleaseTick: 100 },
    }).status,
    'typed-supply-insufficient',
  );
});
test('zero magic compiled isolated task needs no invented factories', () => {
  const p = selectFixedIntervalGuardedTypedMagicSupply({
    ...r,
    schedule: { ...schedule, tasks: [schedule.tasks[0]!], order: [0] },
    maxFactoryPhysicalQubits: 0,
  });
  assert.equal(p.status, 'minimum-declared-typed-cohorts');
  assert.equal(p.certificate?.totalFactoryPhysicalQubits, '0');
  assert.deepEqual(
    p.certificate?.pools.map((x) => x.status),
    ['no-demand', 'no-demand'],
  );
});

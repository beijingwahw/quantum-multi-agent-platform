import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareFixedIntervalGuardedLogicalShotCost } from '../src/research/fixed-interval-guarded-logical-shot-cost.js';
const schedule = {
  resources: ['a'],
  tasks: [
    { id: 'A', start: 0, end: 3, eligible: [{ resource: 'a', value: 4 }] },
    { id: 'B', start: 1, end: 3, eligible: [{ resource: 'a', value: 7 }] },
  ],
  order: [0, 1],
  maxPairChecks: 100,
  maxConflicts: 100,
  maxReplayWork: 100,
  maxStateWork: 10000,
  maxStates: 100,
  maxTransitions: 100,
  maxOrderNodes: 10000,
  maxOrderWork: 100000,
};
const shotPolicy = {
  desiredAtLeastOneSuccess: { numerator: '19', denominator: '20' },
  maximumShots: 100,
  maxIntegerBits: 1024,
  maxWork: 10000,
};
test('matched minimum preparation counts bind to replayed H CX Rz logical totals without a native time claim', () => {
  const p = compareFixedIntervalGuardedLogicalShotCost({
    schedule,
    shotPolicy,
    maxLogicalGates: 1000,
    maxGateReplayWork: 1000,
  });
  assert.equal(p.status, 'compared');
  assert.deepEqual(
    p.certificate?.arms.map((a) => a.logicalGateTotals?.total),
    ['66', '132', '60'],
  );
  assert.deepEqual(
    p.certificate?.arms.map((a) => a.logicalGateTotals?.cx),
    ['0', '44', '20'],
  );
  assert.equal(
    compareFixedIntervalGuardedLogicalShotCost({
      schedule,
      shotPolicy,
      maxLogicalGates: 1,
      maxGateReplayWork: 1000,
    }).status,
    'logical-compilation-withheld',
  );
});

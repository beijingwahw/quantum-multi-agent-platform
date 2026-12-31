import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareFixedIntervalGuardedShots } from '../src/research/fixed-interval-guarded-shot-comparison.js';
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
test('same ideal optimality target has exact 11/11/5 preparation minima with explicit control costs', () => {
  const p = compareFixedIntervalGuardedShots({ schedule, shotPolicy });
  assert.equal(p.status, 'compared');
  assert.deepEqual(
    p.certificate?.arms.map((a) => a.shotCertificate?.minimumShots),
    [11, 11, 5],
  );
  assert.deepEqual(
    p.certificate?.arms.map((a) => a.logicalVertexRotations),
    ['22', '22', '10'],
  );
  assert.deepEqual(
    p.certificate?.arms.map((a) => a.logicalNeighborControls),
    ['0', '22', '10'],
  );
  const bounded = compareFixedIntervalGuardedShots({
    schedule,
    shotPolicy: { ...shotPolicy, maximumShots: 5 },
  });
  assert.deepEqual(
    bounded.certificate?.arms.map((a) => a.shotStatus),
    ['no-finite-sufficient-shots-in-cap', 'no-finite-sufficient-shots-in-cap', 'certified-minimum'],
  );
});

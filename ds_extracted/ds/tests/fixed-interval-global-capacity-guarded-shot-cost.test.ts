import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareFixedIntervalGlobalCapacityGuardedShotCost } from '../src/research/fixed-interval-global-capacity-guarded-shot-cost.js';
const schedule = {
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
  order: [0, 1, 2],
  maxSweepWork: 100000,
  maxOrderNodes: 1000,
  maxOrderWork: 10000,
};
const shotPolicy = {
  desiredAtLeastOneSuccess: { numerator: '19', denominator: '20' },
  maximumShots: 100,
  maxIntegerBits: 1024,
  maxWork: 10000,
};
test('higher-order matched ideal preparation count distinguishes circuit complexity from success gain', () => {
  const p = compareFixedIntervalGlobalCapacityGuardedShotCost({
    schedule,
    shotPolicy,
    maxWalshWork: 100000,
    maxLogicalGates: 1000,
    maxGateReplayWork: 1000,
  });
  assert.equal(p.status, 'compared');
  assert.deepEqual(
    p.certificate?.arms.map((x) => x.minimumPreparations),
    [23, 23, 11],
  );
  assert.deepEqual(
    p.certificate?.arms.map((x) => x.logicalGateTotals?.total),
    ['207', '690', '330'],
  );
  assert.deepEqual(
    p.certificate?.arms.map((x) => x.logicalGateTotals?.cx),
    ['0', '276', '132'],
  );
});

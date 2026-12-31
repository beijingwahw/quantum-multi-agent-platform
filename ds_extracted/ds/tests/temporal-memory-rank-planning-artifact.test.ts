import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructIdealTemporalBellPairStatistics } from '../src/research/temporal-memory-rank.js';
import { compileTemporalMemoryRankPlanningArtifact } from '../src/core/qpu/temporal-memory-rank-planning-artifact.js';
test('exact temporal table is verified separately from conditional future shot feasibility', () => {
  const table = constructIdealTemporalBellPairStatistics({
    links: 2,
    visibilityNumerators: [10, 10],
    visibilityDenominator: 10,
  });
  const r = {
      table,
      targetLinks: [0, 1],
      futurePlan: {
        failureProbability: { numerator: 1, denominator: 2 },
        settingCosts: [1, 2, 3, 4],
        maxShotsPerSetting: 1,
        maximumTransitions: 1000,
        maximumIntegerBits: 1024,
      },
      maximumReplayTransitions: 1000,
    },
    p = compileTemporalMemoryRankPlanningArtifact(r);
  assert.equal(p.certificate?.decision, 'no-feasible-shot-plan-in-declared-family');
  assert.deepEqual(p.certificate?.currentConditionallyCertifiedTargetLinks, [0, 1]);
  assert.equal(p.certificate?.futureObservedValueGuaranteed, false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditTemporalMemoryRank,
  constructIdealTemporalBellPairStatistics,
} from '../src/research/temporal-memory-rank.js';
import { verifyTemporalMemoryRank } from '../src/research/temporal-memory-rank-replay.js';
const assumptions = {
  twoLevelMemories: true,
  memoryOnlyCommunication: true,
  independentDevices: true,
  fixedCentralMeasurement: true,
  independentRuns: true,
  fixedStrategy: true,
  validTwoLevelRealizationDeclared: true,
};
test('independent rational congruence inertia replays exact temporal rank and rejects changed singular lower bound', () => {
  const stats = constructIdealTemporalBellPairStatistics({
    links: 2,
    visibilityNumerators: [3, 3],
    visibilityDenominator: 10,
  });
  // Use the constructor's exact declared table, not physical counts.
  const r = {
      links: 2,
      centralOutcomes: 4,
      weights: stats.weights,
      assumptions,
      mode: 'exact-distribution' as const,
    },
    p = auditTemporalMemoryRank(r);
  assert.equal(
    verifyTemporalMemoryRank(r, p).certificate?.conditionallyCertifiedQuantumMemories,
    2,
  );
  assert.equal(
    verifyTemporalMemoryRank(r, { ...p, conditionallyCertifiedQuantumMemories: 0 }).status,
    'proof-mismatch',
  );
});

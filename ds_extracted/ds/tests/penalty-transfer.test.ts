import assert from 'node:assert/strict';
import { it } from 'node:test';
import { summarizePenaltyTransfer } from '../src/index.js';
it('finds the feasibility peak and records training/deployment mismatch', () => {
  const r = summarizePenaltyTransfer([
    { deploymentLambda: 1, trainingLambda: 2, angleNorm: 1, feasibility: 0.6, objectiveLoss: 0.2 },
    { deploymentLambda: 2, trainingLambda: 2, angleNorm: 1, feasibility: 0.95, objectiveLoss: 0.3 },
  ]);
  assert.equal(r.peakLambda, 2);
  assert.equal(r.peakFeasibility, 0.95);
  assert.equal(r.mismatchAtPeak, 0);
});
it('drops malformed sweep points rather than promoting them', () => {
  assert.deepEqual(
    summarizePenaltyTransfer([
      { deploymentLambda: -1, trainingLambda: 1, angleNorm: 1, feasibility: 1, objectiveLoss: 0 },
    ]),
    {
      peakLambda: null,
      peakFeasibility: 0,
      mismatchAtPeak: null,
      observations: [],
    },
  );
});

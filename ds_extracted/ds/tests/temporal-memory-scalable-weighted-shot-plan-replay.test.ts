import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTemporalMemoryScalableWeightedShotPlan } from '../src/research/temporal-memory-scalable-weighted-shot-plan.js';
import { verifyTemporalMemoryScalableWeightedShotPlan } from '../src/research/temporal-memory-scalable-weighted-shot-plan-replay.js';
test('independent ray predecessor and continuous lower-bound verification rejects fabricated weighted cost', () => {
  const r = {
      links: 2,
      requiredObservedThirdSingularValueSquaredLower: { numerator: '1', denominator: '1000000' },
      failureProbability: { numerator: 1, denominator: 1000 },
      settingCosts: [1, 2, 4, 8],
      maxShotsPerSetting: 1000000000,
      maximumBinarySteps: 100,
      maximumIntegerBits: 1024,
    },
    p = certifyTemporalMemoryScalableWeightedShotPlan(r);
  assert.equal(
    verifyTemporalMemoryScalableWeightedShotPlan(r, p).status,
    'verified-temporal-scalable-weighted-shot-bracket',
  );
  if (p.status !== 'certified-temporal-scalable-weighted-shot-bracket')
    throw new Error('Expected feasible bracket');
  assert.equal(
    verifyTemporalMemoryScalableWeightedShotPlan(r, {
      ...p,
      certificate: { ...p.certificate, selectedWeightedCost: '1' },
    }).status,
    'proof-mismatch',
  );
});

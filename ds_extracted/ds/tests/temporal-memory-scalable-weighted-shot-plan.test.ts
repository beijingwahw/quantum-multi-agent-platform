import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTemporalMemoryScalableWeightedShotPlan } from '../src/research/temporal-memory-scalable-weighted-shot-plan.js';
test('large practical temporal count scale retains rigorous cost bracket and cap infeasibility', () => {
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
  assert.equal(p.status, 'certified-temporal-scalable-weighted-shot-bracket');
  if (p.status !== 'certified-temporal-scalable-weighted-shot-bracket')
    throw new Error('Expected scalable certificate');
  assert.ok(
    BigInt(p.certificate.selectedWeightedCost) >=
      BigInt(p.certificate.continuousDerivedIntegerCostLower),
  );
  assert.ok(p.certificate.shotsBySetting.every((x) => BigInt(x) > 2000n));
  assert.equal(
    certifyTemporalMemoryScalableWeightedShotPlan({ ...r, maxShotsPerSetting: 100 }).status,
    'certified-temporal-scalable-shot-cap-infeasible',
  );
});

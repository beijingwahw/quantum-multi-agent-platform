import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTemporalMemoryUnequalShotPlan } from '../src/research/temporal-memory-unequal-shot-plan.js';
test('heterogeneous setting costs yield exact finite shot frontier; tiny cap withholds observed-rank feasibility', () => {
  const r = {
    links: 2,
    requiredObservedThirdSingularValueSquaredLower: { numerator: '1', denominator: '1' },
    failureProbability: { numerator: 1, denominator: 2 },
    settingCosts: [1, 2, 3, 4],
    maxShotsPerSetting: 50,
    maximumTransitions: 1000000,
    maximumIntegerBits: 1024,
  };
  const p = certifyTemporalMemoryUnequalShotPlan(r);
  assert.equal(p.status, 'certified-temporal-memory-unequal-shot-plan');
  assert.ok(p.certificate?.selected);
  const shots = p.certificate.selected.shotsBySetting;
  assert.equal(
    p.certificate.selected.weightedCost,
    String(shots.reduce((s, x, i) => s + x * r.settingCosts[i]!, 0)),
  );
  assert.equal(
    certifyTemporalMemoryUnequalShotPlan({ ...r, maxShotsPerSetting: 1 }).certificate?.selected,
    null,
  );
});

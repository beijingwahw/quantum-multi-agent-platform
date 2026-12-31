import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyTemporalMemoryUnequalShotPlan } from '../src/research/temporal-memory-unequal-shot-plan.js';
import { verifyTemporalMemoryUnequalShotPlan } from '../src/research/temporal-memory-unequal-shot-plan-replay.js';
test('independent cost grid retains every exact reciprocal frontier and verifies weighted certification boundary', () => {
  const model = {
      links: 2,
      requiredObservedThirdSingularValueSquaredLower: { numerator: '1', denominator: '1' },
      failureProbability: { numerator: 1, denominator: 2 },
      settingCosts: [1, 2, 3, 4],
      maxShotsPerSetting: 50,
      maximumTransitions: 1000000,
      maximumIntegerBits: 1024,
    },
    r = { model, maximumReplayTransitions: 1000000 },
    p = certifyTemporalMemoryUnequalShotPlan(model);
  assert.equal(
    verifyTemporalMemoryUnequalShotPlan(r, p).status,
    'verified-temporal-memory-unequal-shot-plan',
  );
  if (p.status !== 'certified-temporal-memory-unequal-shot-plan')
    throw new Error('Expected complete plan');
  assert.ok(p.certificate.selected);
  assert.equal(
    verifyTemporalMemoryUnequalShotPlan(r, {
      ...p,
      certificate: { ...p.certificate, selected: { ...p.certificate.selected, weightedCost: '0' } },
    }).status,
    'proof-mismatch',
  );
});

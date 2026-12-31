import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeGkpWeylUnequalShotPlan } from '../src/research/gkp-weyl-unequal-shot-plan.js';
import { verifyGkpWeylUnequalShotPlan } from '../src/research/gkp-weyl-unequal-shot-plan-replay.js';
test('exact unequal-cost minimum finite shot plan matches independent opposite monotone traversal', () => {
  const r = {
    first: { radiusNumerator: 1, radiusDenominator: 2, shotCost: 1, maximumShots: 100 },
    second: { radiusNumerator: 1, radiusDenominator: 2, shotCost: 4, maximumShots: 100 },
    calibrationFailureNumerator: 0,
    targetJointFailureNumerator: 100000000,
    exponentialRationalPower: 32,
    maximumWork: 10000,
  };
  const p = optimizeGkpWeylUnequalShotPlan(r);
  assert.ok(p.certificate);
  assert.ok(p.certificate.jointFailureNumerator <= 100000000);
  assert.equal(
    verifyGkpWeylUnequalShotPlan(r, p).status,
    'verified-optimal-GKP-unequal-shot-confidence-plan',
  );
  assert.equal(
    verifyGkpWeylUnequalShotPlan(r, {
      ...p,
      certificate: { ...p.certificate, firstShots: p.certificate.firstShots + 1 },
    }).status,
    'proof-mismatch',
  );
});

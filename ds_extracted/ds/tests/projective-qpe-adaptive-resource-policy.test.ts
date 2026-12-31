import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectiveQpeAdaptiveResourcePolicy } from '../src/research/projective-qpe-adaptive-resource-policy.js';
import { verifyProjectiveQpeAdaptiveResourcePolicy } from '../src/research/projective-qpe-adaptive-resource-policy-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('hard pathwise cumulative volume distinguishes a feasible adaptive restart from a deadline-only success path', () => {
  const r = {
    ledger: {
      contextId: 'deadline-test',
      modelDigest: 'declared',
      assumptions: 'diagonal-commuting-filters-iid-restarts' as const,
      levels: [
        { id: 'target', initialMass: f(1, 2), target: true, qpeTargetReadout: f(1) },
        { id: 'other', initialMass: f(1, 2), target: false, qpeTargetReadout: f(0) },
      ],
      preparation: { ticks: 1, physicalQubits: 2 },
      phaseEstimation: { ticks: 3, physicalQubits: 4 },
      filters: [
        {
          id: 'filter',
          resources: { ticks: 1, physicalQubits: 2 },
          survival: [
            { levelId: 'target', probability: f(1) },
            { levelId: 'other', probability: f(0) },
          ],
        },
      ],
      maxRationalBits: 128,
    },
    deadlineTicks: 7,
    maximumAttempts: 3,
    maximumWork: 1000,
    minimumJointSuccess: f(3, 4),
  };

  const request = {
    fixedPlanMenu: {
      deadline: { ...r, deadlineTicks: 6 },
      selection: 'optional-filters' as const,
      maximumPlans: 10,
      maximumAggregateWork: 10000,
    },
    maximumPolicyWork: 10000,
    maximumPolicyStates: 1000,
  };

  const q = { ...request, maximumQubitTicks: 20 };
  const p = certifyProjectiveQpeAdaptiveResourcePolicy(q);
  assert.deepEqual(p.certificate?.maximumJointSuccess, f(3, 4));
  assert.equal(
    verifyProjectiveQpeAdaptiveResourcePolicy(q, p, 100000).status,
    'verified-projective-QPE-pathwise-resource-restart-policy',
  );
  const tight = { ...q, maximumQubitTicks: 17 },
    t = certifyProjectiveQpeAdaptiveResourcePolicy(tight);
  assert.deepEqual(t.certificate?.maximumJointSuccess, f(1, 2));
  assert.equal(
    verifyProjectiveQpeAdaptiveResourcePolicy(tight, t, 100000).status,
    'verified-projective-QPE-pathwise-resource-restart-policy',
  );
  assert.equal(
    verifyProjectiveQpeAdaptiveResourcePolicy(q, p, 1).status,
    'independent-resource-policy-work-withheld',
  );
  assert.ok(p.certificate);
  const forged = structuredClone(p);
  forged.certificate.actionMaximumQubitTicks[0]!.maximumQubitTicks = '0';
  assert.equal(
    verifyProjectiveQpeAdaptiveResourcePolicy(q, forged, 100000).status,
    'proof-mismatch',
  );
});

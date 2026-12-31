import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectiveQpeAdaptiveRestartPolicy } from '../src/research/projective-qpe-adaptive-restart-policy.js';
import { verifyProjectiveQpeAdaptiveRestartPolicy } from '../src/research/projective-qpe-adaptive-restart-policy-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('adaptive restart switches from filtered to unfiltered attempt and beats every fixed plan', () => {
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
  const p = certifyProjectiveQpeAdaptiveRestartPolicy(request);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.bestFixedPlanSuccess, f(1, 2));
  assert.deepEqual(p.certificate.maximumJointSuccess, f(3, 4));
  assert.equal(p.certificate.strictAdaptiveImprovementEstablished, true);
  assert.equal(
    verifyProjectiveQpeAdaptiveRestartPolicy(request, p).status,
    'verified-optimal-projective-QPE-adaptive-restart-policy',
  );
  assert.equal(
    verifyProjectiveQpeAdaptiveRestartPolicy(request, {
      ...p,
      certificate: { ...p.certificate, maximumJointSuccess: f(1) },
    }).status,
    'proof-mismatch',
  );
});

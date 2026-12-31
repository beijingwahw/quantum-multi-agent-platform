import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectiveQpeAdaptiveRestartPolicy } from '../src/research/projective-qpe-adaptive-restart-policy.js';
import { verifyProjectiveQpeAdaptiveRestartPolicy } from '../src/research/projective-qpe-adaptive-restart-policy-replay.js';
import { compileProjectiveQpeAdaptiveRestartArtifact } from '../src/core/qpu/projective-qpe-adaptive-restart-artifact.js';
import { verifyProjectiveQpeAdaptiveRestartArtifact } from '../src/core/qpu/projective-qpe-adaptive-restart-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('actual adaptive restart policy and materialized lookup never choose original peak-inadmissible action', () => {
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
          resources: { ticks: 1, physicalQubits: 20 },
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

  const uncapped = certifyProjectiveQpeAdaptiveRestartPolicy(request);
  assert.deepEqual(uncapped.certificate?.maximumJointSuccess, f(3, 4));
  const q = { ...request, maximumPeakPhysicalQubits: 4 };
  const p = certifyProjectiveQpeAdaptiveRestartPolicy(q);
  assert.deepEqual(p.certificate?.eligiblePlanIndices, [0]);
  assert.deepEqual(p.certificate?.maximumJointSuccess, f(1, 2));
  assert.equal(
    verifyProjectiveQpeAdaptiveRestartPolicy(q, p).status,
    'verified-optimal-projective-QPE-adaptive-restart-policy',
  );
  assert.equal(verifyProjectiveQpeAdaptiveRestartPolicy(q, uncapped).status, 'proof-mismatch');
  const a = { policy: q, maximumReachableRows: 1000 },
    artifact = compileProjectiveQpeAdaptiveRestartArtifact(a);
  assert.ok(artifact.certificate);
  assert.ok(
    artifact.certificate.rows.every((row) => row.planIndex === null || row.planIndex === 0),
  );
  assert.ok(verifyProjectiveQpeAdaptiveRestartArtifact(a, artifact).certificate);
  assert.equal(
    certifyProjectiveQpeAdaptiveRestartPolicy({ ...q, maximumPeakPhysicalQubits: 3 }).certificate,
    null,
  );
});

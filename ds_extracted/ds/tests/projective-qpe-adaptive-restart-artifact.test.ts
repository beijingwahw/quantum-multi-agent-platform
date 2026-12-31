import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileProjectiveQpeAdaptiveRestartArtifact } from '../src/core/qpu/projective-qpe-adaptive-restart-artifact.js';
import { verifyProjectiveQpeAdaptiveRestartArtifact } from '../src/core/qpu/projective-qpe-adaptive-restart-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('verified adaptive restart lookup materializes filtered then baseline plan', () => {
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

  const artifactRequest = { policy: request, maximumReachableRows: 100 };
  const p = compileProjectiveQpeAdaptiveRestartArtifact(artifactRequest);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.maximumJointSuccess, f(3, 4));
  const first = p.certificate.rows.find(
    (x) => x.state.remainingTicks === 6 && x.state.remainingAttempts === 3,
  );
  const second = p.certificate.rows.find(
    (x) => x.state.remainingTicks === 4 && x.state.remainingAttempts === 2,
  );
  assert.deepEqual(first?.filterIds, ['filter']);
  assert.deepEqual(second?.filterIds, []);
  assert.equal(
    verifyProjectiveQpeAdaptiveRestartArtifact(artifactRequest, p).status,
    'verified-projective-QPE-adaptive-restart-artifact',
  );
  assert.equal(
    verifyProjectiveQpeAdaptiveRestartArtifact(artifactRequest, {
      ...p,
      certificate: { ...p.certificate, rows: p.certificate.rows.slice(1) },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    compileProjectiveQpeAdaptiveRestartArtifact({ ...artifactRequest, maximumReachableRows: 1 })
      .status,
    'projective-QPE-core-restart-table-cap-withheld',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileProjectiveQpeAdaptiveResourceArtifact } from '../src/core/qpu/projective-qpe-adaptive-resource-artifact.js';
import { verifyProjectiveQpeAdaptiveResourceArtifact } from '../src/core/qpu/projective-qpe-adaptive-resource-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('verified finite resource lookup reaches only positive-probability residual states and rejects forged original volume', () => {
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

  const q = {
    policy: { ...request, maximumQubitTicks: 20 },
    maxIndependentWork: 100000,
    maximumReachableRows: 1000,
  };
  const e = compileProjectiveQpeAdaptiveResourceArtifact(q);
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.maximumJointSuccess, f(3, 4));
  assert.equal(
    verifyProjectiveQpeAdaptiveResourceArtifact(q, e).status,
    'verified-projective-QPE-resource-restart-artifact',
  );
  assert.ok(e.certificate.rows.some((row) => row.state.remainingQubitTicks === 16));
  assert.ok(e.certificate.rows.every((row) => row.state.remainingQubitTicks >= 0));
  const forged = structuredClone(e);
  const row = forged.certificate.rows.find((x) => x.action === 'start-declared-plan')!;
  const first = row.failures[0]!;
  first.qubitTicks = '0';
  assert.equal(verifyProjectiveQpeAdaptiveResourceArtifact(q, forged).status, 'proof-mismatch');
  assert.equal(
    compileProjectiveQpeAdaptiveResourceArtifact({ ...q, maximumReachableRows: 1 }).certificate,
    null,
  );
});

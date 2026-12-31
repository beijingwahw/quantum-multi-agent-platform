import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileComplexDephasingRecoveryPlanningArtifact } from '../src/core/qpu/complex-dephasing-recovery-planning-artifact.js';
import { verifyComplexDephasingRecoveryPlanningArtifact } from '../src/core/qpu/complex-dephasing-recovery-planning-artifact-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
const r = {
  labels: [
    {
      id: 'p',
      weightedCorrelation: [
        [z(1, 2), z(0, 2, 1)],
        [z(0, 2, -1), z(1, 2)],
      ],
    },
    {
      id: 'm',
      weightedCorrelation: [
        [z(1, 2), z(0, 2, -1)],
        [z(0, 2, 1), z(1, 2)],
      ],
    },
  ],
  maxPartitions: 2,
  maxIntegerBits: 128,
  dyadicDualBits: 4,
  maxPrimalPhaseAssignments: 4,
  maxDualPsdChecks: 32,
  maxTotalPhaseAssignments: 12,
  maxTotalDualPsdChecks: 96,
};
test('independent core verifier rejects corrupted labels and unearned hardware or optimum claims', () => {
  const p = compileComplexDephasingRecoveryPlanningArtifact(r),
    v = verifyComplexDephasingRecoveryPlanningArtifact(r, p);
  assert.equal(v.status, 'verified-complex-dephasing-core-recovery-plan');
  assert.equal(v.certificate?.hardwareRecoveryExecuted, false);
  const bad = structuredClone(p);
  bad.certificate!.plan.cells[0]!.labelIds[0] = 'm';
  assert.equal(verifyComplexDephasingRecoveryPlanningArtifact(r, bad).status, 'proof-mismatch');
  const bad2 = structuredClone(p);
  bad2.certificate!.plan.fidelityLowerBound.numerator = '2';
  assert.equal(verifyComplexDephasingRecoveryPlanningArtifact(r, bad2).status, 'proof-mismatch');
});

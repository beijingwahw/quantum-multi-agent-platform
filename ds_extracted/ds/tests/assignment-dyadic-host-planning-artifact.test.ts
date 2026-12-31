import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileAssignmentDyadicHostPlanningArtifact } from '../src/core/qpu/assignment-dyadic-host-planning-artifact.js';
import { verifyAssignmentDyadicHostPlanningArtifact } from '../src/core/qpu/assignment-dyadic-host-planning-artifact-replay.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
test('fractional hard assignment welfare binds independently verified opt-in classical host plan', () => {
  const r = {
    problem: {
      taskIds: ['t0', 't1'],
      agentIds: ['a0', 'a1'],
      weights: [
        [1.5, 0.25],
        [0.75, 2.25],
      ],
      ineligible: [
        [false, false],
        [false, false],
      ],
      couplings: new Map<number, number>(),
      penaltyOneHot: 1,
      penaltyCapacity: 2,
    },
    calibration: {
      additiveTolerance: 0,
      maximumStates: 16,
      maximumWork: 100000,
      maximumIntegerBits: 4096,
    },
    maximumHostWork: 100000,
    maximumEvaluationWork: 100000,
    maximumEnergyRows: 16,
  };
  const p = compileAssignmentDyadicHostPlanningArtifact(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.decision, 'admitted-opt-in-classical-host-plan');
  assert.deepEqual(p.certificate.assignment, [0, 1]);
  assert.equal(p.certificate.exactNegativeWelfareUnits, String(exactBinary64Units(-3.75)));
  assert.equal(r.problem.penaltyOneHot, 1);
  assert.equal(
    verifyAssignmentDyadicHostPlanningArtifact(r, p).status,
    'verified-assignment-dyadic-host-planning-artifact',
  );
  assert.equal(
    verifyAssignmentDyadicHostPlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, assignment: [1, 0] },
    }).status,
    'proof-mismatch',
  );
  const infeasible = {
    ...r,
    problem: {
      ...r.problem,
      ineligible: [
        [true, true],
        [false, false],
      ],
    },
  };
  assert.equal(
    compileAssignmentDyadicHostPlanningArtifact(infeasible).certificate?.decision,
    'hard-infeasible',
  );
});

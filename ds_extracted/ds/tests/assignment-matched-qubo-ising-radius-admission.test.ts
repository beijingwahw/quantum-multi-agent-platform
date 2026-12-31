import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileAssignmentMatchedQuboIsingRadiusAdmission } from '../src/core/qpu/assignment-matched-qubo-ising-radius-admission.js';
import { verifyAssignmentMatchedQuboIsingRadiusAdmission } from '../src/core/qpu/assignment-matched-qubo-ising-radius-admission-replay.js';
test('matched actual QUBO and Ising coefficient-box admissions require both strict radii', () => {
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

  const request = { planning: r, maximumCompiledWork: 100000 };

  const radius = { compiled: request, mode: 'hard-optimality' as const, maximumPairWork: 100000 };

  const requestRadius = {
    qubo: radius,
    ising: {
      mode: 'hard-optimality' as const,
      additiveTolerance: 0,
      maxStates: 16,
      maxPairWork: 100000,
    },
    requiredQuboAbsoluteRadius: 0,
    requiredIsingAbsoluteRadius: 0,
  };
  const p = compileAssignmentMatchedQuboIsingRadiusAdmission(requestRadius);
  assert.ok(p.certificate);
  assert.equal(p.certificate.decision, 'admitted-both-declared-coordinate-boxes');
  assert.equal(
    verifyAssignmentMatchedQuboIsingRadiusAdmission(requestRadius, p).status,
    'verified-assignment-matched-QUBO-Ising-radius-admission',
  );
  const failed = compileAssignmentMatchedQuboIsingRadiusAdmission({
    ...requestRadius,
    requiredIsingAbsoluteRadius: 1000,
  });
  assert.ok(failed.certificate);
  assert.equal(failed.certificate.plan, null);
});

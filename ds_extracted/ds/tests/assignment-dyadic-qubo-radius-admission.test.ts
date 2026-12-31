import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileAssignmentDyadicQuboRadiusAdmission } from '../src/core/qpu/assignment-dyadic-qubo-radius-admission.js';
import { verifyAssignmentDyadicQuboRadiusAdmission } from '../src/core/qpu/assignment-dyadic-qubo-radius-admission-replay.js';
test('actual rounded assignment radius admission withholds insufficient radius margin', () => {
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

  const requestRadius = { radius, requiredAbsoluteCoefficientRadius: 0 };
  const p = compileAssignmentDyadicQuboRadiusAdmission(requestRadius);
  assert.ok(p.certificate?.plan);
  assert.equal(p.certificate.decision, 'admitted-declared-QUBO-radius-host-plan');
  assert.equal(
    verifyAssignmentDyadicQuboRadiusAdmission(requestRadius, p).status,
    'verified-assignment-QUBO-radius-admission',
  );
  const oversized = { ...requestRadius, requiredAbsoluteCoefficientRadius: 1000 };
  const failed = compileAssignmentDyadicQuboRadiusAdmission(oversized);
  assert.ok(failed.certificate);
  assert.equal(failed.certificate.plan, null);
  assert.equal(failed.certificate.decision, 'withhold-declared-radius-host-plan');
  assert.equal(
    verifyAssignmentDyadicQuboRadiusAdmission(oversized, failed).status,
    'verified-assignment-QUBO-radius-admission',
  );
});

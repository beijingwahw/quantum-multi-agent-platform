import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyAssignmentDyadicCompiledHostAdmission } from '../src/core/qpu/assignment-dyadic-compiled-host-admission.js';
import { verifyAssignmentDyadicCompiledHostAdmission } from '../src/core/qpu/assignment-dyadic-compiled-host-admission-replay.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
test('actual fractional assignment QUBO compiler and host response population preserve hard optimum', () => {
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
  const p = certifyAssignmentDyadicCompiledHostAdmission(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.admission, 'admitted-actual-compiled-host-priorities');
  assert.equal(p.certificate.exactBestHardWelfareUnits, String(exactBinary64Units(3.75)));
  assert.equal(
    verifyAssignmentDyadicCompiledHostAdmission(request, p).status,
    'verified-actual-assignment-dyadic-compiled-host-audit',
  );
  assert.equal(
    verifyAssignmentDyadicCompiledHostAdmission(request, {
      ...p,
      certificate: { ...p.certificate, calibratedPenaltyOneHot: 0 },
    }).status,
    'proof-mismatch',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyAssignmentDyadicQuboRobustRadius } from '../src/research/assignment-dyadic-qubo-robust-radius.js';
import { verifyAssignmentDyadicQuboRobustRadius } from '../src/research/assignment-dyadic-qubo-robust-radius-replay.js';
test('actual fractional assignment QUBO certifies exact positive independent box radius with replay', () => {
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
  const p = certifyAssignmentDyadicQuboRobustRadius(radius);
  assert.ok(p.certificate);
  assert.equal(p.certificate.positiveRadiusEstablished, true);
  assert.equal(
    verifyAssignmentDyadicQuboRobustRadius(radius, p).status,
    'verified-exact-assignment-QUBO-independent-box-radius',
  );
  assert.equal(
    verifyAssignmentDyadicQuboRobustRadius(radius, {
      ...p,
      certificate: { ...p.certificate, limitingExcluded: null },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyAssignmentDyadicQuboRobustRadius({ ...radius, maximumPairWork: 1 }).status,
    'assignment-QUBO-radius-work-withheld',
  );
});

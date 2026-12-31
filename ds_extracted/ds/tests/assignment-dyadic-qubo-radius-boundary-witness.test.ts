import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyAssignmentDyadicQuboRadiusBoundaryWitness } from '../src/research/assignment-dyadic-qubo-radius-boundary-witness.js';
import { verifyAssignmentDyadicQuboRadiusBoundaryWitness } from '../src/research/assignment-dyadic-qubo-radius-boundary-witness-replay.js';
test('exact QUBO adverse boundary corner exhibits excluded tolerance response', () => {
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

  const boundary = { radius, maximumBoundaryWork: 100000 };
  const p = certifyAssignmentDyadicQuboRadiusBoundaryWitness(boundary);
  assert.ok(p.certificate);
  assert.equal(p.certificate.strictBoundaryFailsDeclaredGuarantee, true);
  assert.ok(p.certificate.excludedToleranceResponseStates.length > 0);
  assert.equal(
    verifyAssignmentDyadicQuboRadiusBoundaryWitness(boundary, p).status,
    'verified-exact-assignment-QUBO-radius-boundary-witness',
  );
  assert.equal(
    verifyAssignmentDyadicQuboRadiusBoundaryWitness(boundary, {
      ...p,
      certificate: { ...p.certificate, excludedToleranceResponseStates: [] },
    }).status,
    'proof-mismatch',
  );
});

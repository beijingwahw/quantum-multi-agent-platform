import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { prepareCertifiedQpuPenaltyAdmission } from '../src/core/qpu/certified-penalty-admission.js';
import { calibrateAssignmentDyadicPenaltyFrontier } from '../src/research/assignment-dyadic-penalty.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[0, 0]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 10,
  penaltyCapacity: 10,
};
const policy = {
  additiveTolerance: 0,
  maxIntegerPenalty: 8,
  maxStates: 16,
  maxCompiledVerifications: 4,
};
test('actual admission strictly gates declared uniform host radius and binds evidence to the accepted frontier', () => {
  const e = prepareCertifiedQpuPenaltyAdmission(p, {
    ...policy,
    requiredUniformIsingRadius: { radius: 0.1, maxPairWork: 1000 },
  });
  assert.equal(e.evidence.radiusVerificationCount, 1);
  const proof = e.evidence.uniformIsingRadiusEvidence!;
  assert.equal(proof.scope, 'declared-host-coefficient-radius-not-device');
  assert.ok(proof.strictRadiusCeiling);
  assert.throws(
    () =>
      prepareCertifiedQpuPenaltyAdmission(p, {
        ...policy,
        requiredUniformIsingRadius: { radius: 1, maxPairWork: 1000 },
      }),
    /ising-radius-not-certified/,
  );
  assert.throws(
    () =>
      prepareCertifiedQpuPenaltyAdmission(p, {
        ...policy,
        requiredUniformIsingRadius: { radius: 0, maxPairWork: 1 },
      }),
    /ising-radius-not-certified/,
  );
  assert.equal(
    prepareCertifiedQpuPenaltyAdmission(p, policy).evidence.uniformIsingRadiusEvidence,
    undefined,
  );
  assert.throws(
    () =>
      calibrateAssignmentDyadicPenaltyFrontier(p, {
        ...policy,
        requiredUniformIsingRadius: { radius: 0.1, maxPairWork: 1000 },
      }),
    /radius policy/,
  );
});

test('bounded radius candidate expansion finds a stronger nonfrontier penalty without claiming a global optimum', () => {
  const result = prepareCertifiedQpuPenaltyAdmission(p, {
    ...policy,
    maxCompiledVerifications: 5,
    requiredUniformIsingRadius: { radius: 1, maxPairWork: 1000 },
  });
  assert.equal(result.problem.penaltyOneHot, 5);
  assert.equal(result.problem.penaltyCapacity, 0);
  assert.equal(result.evidence.compiledVerificationCount, 5);
  assert.ok(
    result.evidence.expandedCandidateCount <= 2 * result.evidence.compiledVerificationCount,
  );
  assert.ok(result.evidence.expandedCandidateCount > 0);
  assert.equal(prepareCertifiedQpuPenaltyAdmission(p, policy).evidence.expandedCandidateCount, 0);
});

test('rejected radius search exposes the strongest completed candidate and unexamined queue, not a global impossibility', () => {
  const check = { ...policy, requiredUniformIsingRadius: { radius: 1, maxPairWork: 1000 } };
  assert.throws(
    () => prepareCertifiedQpuPenaltyAdmission(p, check),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      const cause = error.cause as {
        kind: string;
        verifiedCandidates: number;
        strongestCompletedCandidate: {
          oneHot: number;
          strictRadiusCeiling: { numerator: string; denominator: number };
        } | null;
        unexaminedCandidateCount: number;
      };
      assert.equal(cause.kind, 'declared-host-radius-search-withheld');
      assert.equal(cause.verifiedCandidates, 4);
      assert.equal(cause.strongestCompletedCandidate?.oneHot, 4);
      const ceiling = cause.strongestCompletedCandidate.strictRadiusCeiling;
      assert.equal(BigInt(ceiling.numerator), BigInt(ceiling.denominator) * (1n << 1074n));
      assert.ok(cause.unexaminedCandidateCount > 0);
      return true;
    },
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  certifyProjectiveConstrainedQite,
  type ProjectiveConstrainedQiteRequest,
} from '../src/research/projective-constrained-qite.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const rational = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const psi = [c(3, 0, 5), c(4, 0, 5)];
const Z = [
  [c(1), c(0)],
  [c(0), c(-1)],
];
const X = [
  [c(0), c(1)],
  [c(1), c(0)],
];
const Y = [
  [c(0), c(0, -1)],
  [c(0, 1), c(0)],
];
const XY = [
  [c(0), c(1, -1)],
  [c(1, 1), c(0)],
];
const I = [
  [c(1), c(0)],
  [c(0), c(1)],
];
const base: ProjectiveConstrainedQiteRequest = {
  state: psi,
  hamiltonian: Z,
  constraints: [],
  generatorPool: [XY],
  maxIntegerBits: 1024,
};

test('exact local phase optimization strictly improves a one-generator rational fixture', () => {
  const result = certifyProjectiveConstrainedQite(base);
  assert.deepEqual(result.exactEnergyRate, rational(-1152, 625));
  assert.deepEqual(result.zeroPhase.coefficients, [rational(12, 25)]);
  assert.deepEqual(result.zeroPhase.residualSquared, rational(288, 625));
  assert.deepEqual(result.jointPhase.coefficients[0], rational(300, 337));
  assert.deepEqual(result.jointPhase.residualSquared, rational(14112, 210625));
  assert.deepEqual(result.jointPhase.phaseDirectionComponent, rational(0));
  assert.equal(result.strictGain, true);
  assert.equal(result.bothPreserveConstraints, true);
  assert.equal(result.conditionalEnergyDescentIdentity, true);
  assert.deepEqual(
    result.constraintPreservingJoint.residualSquared,
    result.jointPhase.residualSquared,
  );
});

test('a constraint-violating fitted tangent is not credited with conditional energy identity; exact feasible fit is separately projected', () => {
  const result = certifyProjectiveConstrainedQite({ ...base, constraints: [Y] });
  assert.deepEqual(result.exactEnergyRate, rational(-1152, 625));
  assert.equal(result.bothPreserveConstraints, false);
  assert.equal(result.conditionalEnergyDescentIdentity, false);
  assert.notDeepEqual(result.jointPhase.constraintRates, [rational(0)]);
  assert.deepEqual(result.constraintPreservingJoint.constraintRates, [rational(0)]);
  assert.deepEqual(result.constraintPreservingJoint.energyRate, rational(0));
  assert.deepEqual(result.constraintPreservingJoint.residualSquared, rational(576, 625));
});

test('rank-deficient constraints and redundant generator pool retain a unique physical tangent without regularization', () => {
  const constrained = certifyProjectiveConstrainedQite({
    ...base,
    constraints: [Z, Z],
    generatorPool: [XY, XY, I],
  });
  assert.equal(constrained.constraintRank, 1);
  assert.deepEqual(constrained.constraintMultipliers, [rational(-1), rational(0)]);
  assert.deepEqual(constrained.exactEnergyRate, rational(0));
  assert.deepEqual(constrained.jointPhase.residualSquared, rational(0));
  const redundant = certifyProjectiveConstrainedQite({ ...base, generatorPool: [XY, XY, I] });
  assert.equal(redundant.jointPhase.rank, 2);
  assert.equal(redundant.zeroPhase.rank, 2);
  assert.equal(redundant.strictGain, false);
  assert.deepEqual(
    redundant.jointPhase.residualSquared,
    certifyProjectiveConstrainedQite(base).jointPhase.residualSquared,
  );
});

test('global phase is unobservable and empty pools return no fictitious descent', () => {
  const original = certifyProjectiveConstrainedQite(base);
  const transformed = certifyProjectiveConstrainedQite({
    ...base,
    state: [c(0, 3, 5), c(0, 4, 5)],
  });
  assert.deepEqual(transformed.residualGain, original.residualGain);
  assert.deepEqual(transformed.jointPhase.energyRate, original.jointPhase.energyRate);
  const empty = certifyProjectiveConstrainedQite({ ...base, generatorPool: [] });
  assert.deepEqual(empty.jointPhase.energyRate, rational(0));
  assert.deepEqual(empty.jointPhase.residualSquared, rational(576, 625));
  assert.equal(empty.strictGain, false);
});

test('fails closed for nonnormalized states, non-Hermitian operators and noncommuting constraints', () => {
  assert.throws(
    () => certifyProjectiveConstrainedQite({ ...base, state: [c(1), c(1)] }),
    /normalized/,
  );
  assert.throws(
    () =>
      certifyProjectiveConstrainedQite({
        ...base,
        hamiltonian: [
          [c(1), c(1)],
          [c(0), c(1)],
        ],
      }),
    /Hermitian/,
  );
  assert.throws(
    () => certifyProjectiveConstrainedQite({ ...base, constraints: [X, Z] }),
    /commute/,
  );
});

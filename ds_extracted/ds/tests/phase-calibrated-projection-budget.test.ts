import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAncillaQuadratureCalibration,
  evaluatePhaseCalibratedProjection,
  type PhaseCalibratedProjectionRequest,
} from '../src/research/phase-calibrated-projection-budget.js';
const c = (r: number, i = 0, d = 1) => ({
  realNumerator: r,
  imaginaryNumerator: i,
  denominator: d,
});
const f = (numerator: number, denominator = 1) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
const base: PhaseCalibratedProjectionRequest = {
  contextId: 'projection',
  referencePreparationId: 'U',
  inputPreparationId: 'V',
  relativePhaseFrame: 'stable',
  trueOverlap: c(1, 0, 2),
  appliedCoefficient: c(1, 0, 2),
  maxResidualProbability: { numerator: 0, denominator: 1 },
  costs: {
    directPerAttempt: 10,
    interferencePerAttempt: 2,
    calibrationTotal: 20,
    qualifiedOutputs: 10,
  },
  maxRationalBits: 256,
};
test('exact matched projection reports both success and full preparation/calibration cost', () => {
  const got = evaluatePhaseCalibratedProjection(base);
  assert.deepEqual(got.directSuccess, f(3, 4));
  assert.deepEqual(got.interferenceSuccess, f(3, 10));
  assert.deepEqual(got.conditionalProjectionFidelity, f(1));
  assert.deepEqual(got.interferenceExpectedCostPerQualifiedOutput, f(26, 3));
  assert.equal(got.preferredDeclaredCostRoute, 'interference');
  assert.equal(
    evaluatePhaseCalibratedProjection({ ...base, costs: { ...base.costs, calibrationTotal: 100 } })
      .preferredDeclaredCostRoute,
    'direct',
  );
});
test('wrong phase raises raw postselection success without increasing orthogonal mass', () => {
  const bad = evaluatePhaseCalibratedProjection({ ...base, appliedCoefficient: c(-1, 0, 2) });
  assert.equal(bad.qualified, false);
  assert.equal(bad.preferredDeclaredCostRoute, 'direct');
  assert.deepEqual(bad.interferenceSuccess, f(7, 10));
  assert.deepEqual(bad.interferenceOrthogonalJointMass, f(3, 10));
  assert.deepEqual(bad.conditionalResidual, f(4, 7));
  assert.equal(bad.interferenceExpectedCostPerQualifiedOutput, null);
  const zero = evaluatePhaseCalibratedProjection({
    ...base,
    trueOverlap: c(1),
    appliedCoefficient: c(-1),
  });
  assert.equal(zero.status, 'zero-ideal-orthogonal-component');
  assert.deepEqual(zero.interferenceSuccess, f(1));
  assert.equal(zero.qualified, false);
});
test('phase is referenced to coherent preparation and orthogonal input does not need calibration', () => {
  const orth = evaluatePhaseCalibratedProjection({
    ...base,
    trueOverlap: c(0),
    appliedCoefficient: c(0),
  });
  assert.equal(orth.alreadyOrthogonal, true);
  assert.equal(orth.preferredDeclaredCostRoute, 'bypass-already-orthogonal');
  assert.deepEqual(orth.directSuccess, f(1));
  assert.deepEqual(orth.interferenceSuccess, f(1, 2));
  const imag = evaluatePhaseCalibratedProjection({
    ...base,
    trueOverlap: c(0, 1, 2),
    appliedCoefficient: c(0, 1, 2),
  });
  assert.equal(imag.exactCancellation, true);
  assert.notEqual(
    imag.contextDigest,
    evaluatePhaseCalibratedProjection({
      ...base,
      trueOverlap: c(0, 1, 2),
      appliedCoefficient: c(0, 1, 2),
      relativePhaseFrame: 'new',
    }).contextDigest,
  );
  assert.throws(
    () => evaluatePhaseCalibratedProjection({ ...base, trueOverlap: c(2) }),
    /contraction/,
  );
});

test('finite-shot quadrature certificate resolves a strong phase signal but not weak signal', () => {
  const model = {
    contextId: 'finite',
    referencePreparationId: 'U',
    inputPreparationId: 'V',
    relativePhaseFrame: 'stable',
    calibrationAmplitude: { numerator: 1, denominator: 2 },
    quadratures: [
      {
        batchId: 'x',
        setting: 'zero' as const,
        shots: 10000,
        zeroCounts: 3000,
        radius: { numerator: 1, denominator: 50 },
      },
      {
        batchId: 'y',
        setting: 'pi-over-two' as const,
        shots: 10000,
        zeroCounts: 5000,
        radius: { numerator: 1, denominator: 50 },
      },
    ],
    maxCalibrationFailureProbability: { numerator: 1, denominator: 20 },
    appliedCoefficient: c(1, 0, 2),
    maxResidualProbability: { numerator: 1, denominator: 100 },
    maxRationalBits: 4096,
  };
  const got = certifyAncillaQuadratureCalibration(model);
  assert.equal(got.confidenceCertified, true);
  assert.deepEqual(got.overlapBox.real, { lower: f(9, 20), upper: f(11, 20) });
  assert.deepEqual(got.overlapBox.imaginary, { lower: f(-1, 20), upper: f(1, 20) });
  assert.deepEqual(got.conditionalResidualUpperBound, f(1, 140));
  assert.equal(got.qualified, true);
  const lessEqual = (
    a: { numerator: string; denominator: string },
    b: { numerator: string; denominator: string },
  ) => BigInt(a.numerator) * BigInt(b.denominator) <= BigInt(b.numerator) * BigInt(a.denominator);
  // Check the complete 11x11 rational grid inside the admitted box.
  for (let re = 45; re <= 55; re++)
    for (let im = -5; im <= 5; im++) {
      const point = evaluatePhaseCalibratedProjection({ ...base, trueOverlap: c(re, im, 100) });
      assert.ok(lessEqual(point.conditionalResidual!, got.conditionalResidualUpperBound));
      assert.ok(lessEqual(got.interferenceSuccessLowerBound, point.interferenceSuccess!));
    }
  const weak = certifyAncillaQuadratureCalibration({
    ...model,
    calibrationAmplitude: { numerator: 1, denominator: 100 },
    quadratures: model.quadratures.map((q) => ({ ...q, zeroCounts: 5000 })),
    appliedCoefficient: c(1, 0, 100),
  });
  assert.equal(weak.confidenceCertified, true);
  assert.equal(weak.qualified, false);
  const short = certifyAncillaQuadratureCalibration({
    ...model,
    quadratures: model.quadratures.map((q) => ({
      ...q,
      shots: 100,
      zeroCounts: q.setting === 'zero' ? 30 : 50,
    })),
  });
  assert.equal(short.confidenceCertified, false);
  assert.equal(short.qualified, false);
  assert.throws(
    () =>
      certifyAncillaQuadratureCalibration({
        ...model,
        quadratures: model.quadratures.map((q) => ({ ...q, batchId: 'same' })),
      }),
    /reused/,
  );
});

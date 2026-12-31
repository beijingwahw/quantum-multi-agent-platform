import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileChargeCanonicalGeneratorPlanningArtifact } from '../src/core/qpu/charge-canonical-generator-planning-artifact.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('three charge sectors reduce coefficient slots from nine to three, but negative rate fails PSD requirement', () => {
  const model = {
      dimension: 2,
      charges: [0, 1],
      maxIntegerBits: 128,
      generatorImages: [
        [
          [z(0), z(0)],
          [z(0), z(0)],
        ],
        [
          [z(0), z(-1, 0, 2)],
          [z(0), z(0)],
        ],
        [
          [z(0), z(0)],
          [z(-1, 0, 2), z(0)],
        ],
        [
          [z(1), z(0)],
          [z(0), z(-1)],
        ],
      ],
    },
    r = {
      model,
      requireChargeCovariance: true,
      requireInstantaneousPositiveSemidefinite: true,
      maximumCoefficientSlots: 3,
      maximumNonzeroCoefficients: 1,
    },
    p = compileChargeCanonicalGeneratorPlanningArtifact(r);
  assert.equal(p.certificate?.admitted, true);
  assert.equal(p.certificate?.metrics.fullCoefficientSlots, 9);
  assert.equal(p.certificate?.metrics.selectedCoefficientSlots, 3);
  const negative = {
    ...model,
    generatorImages: model.generatorImages.map((matrix) =>
      matrix.map((row) =>
        row.map((x) => ({
          ...x,
          realNumerator: -x.realNumerator,
          imaginaryNumerator: -x.imaginaryNumerator,
        })),
      ),
    ),
  };
  assert.deepEqual(
    compileChargeCanonicalGeneratorPlanningArtifact({ ...r, model: negative }).certificate
      ?.rejections,
    ['instantaneous-Kossakowski-positivity'],
  );
});

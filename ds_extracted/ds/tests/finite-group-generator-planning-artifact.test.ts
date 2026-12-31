import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteGroupGeneratorPlanningArtifact } from '../src/core/qpu/finite-group-generator-planning-artifact.js';
import { verifyFiniteGroupGeneratorPlanningArtifact } from '../src/core/qpu/finite-group-generator-planning-artifact-replay.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const z = c(0),
  one = c(1),
  zero = [
    [z, z],
    [z, z],
  ];
test('exact finite group admission requires explicit projection and bounded change; forged selection fails independently', () => {
  const model = {
    dimension: 2,
    generatorImages: [
      zero,
      [
        [z, c(-2, 2)],
        [z, z],
      ],
      [
        [z, z],
        [c(-2, -2), z],
      ],
      zero,
    ],
    unitaryGenerators: [
      {
        id: 'I',
        matrix: [
          [one, z],
          [z, one],
        ],
      },
      {
        id: 'X',
        matrix: [
          [z, one],
          [one, z],
        ],
      },
    ],
    maxRationalBits: 256,
  };
  const r = {
    model,
    allowSymmetryProjection: true,
    requireInstantaneousGksl: true,
    maximumSquaredHilbertSchmidtChange: { numerator: 8, denominator: 1 },
  };
  const e = compileFiniteGroupGeneratorPlanningArtifact(r);
  assert.equal(e.certificate?.admitted, true);
  assert.equal(verifyFiniteGroupGeneratorPlanningArtifact(r, e).certificate?.admitted, true);
  for (const other of [
    { ...r, allowSymmetryProjection: false },
    { ...r, maximumSquaredHilbertSchmidtChange: { numerator: 7, denominator: 1 } },
  ]) {
    const withheld = compileFiniteGroupGeneratorPlanningArtifact(other);
    assert.equal(withheld.certificate?.admitted, false);
    assert.equal(withheld.certificate?.selectedImages, null);
    assert.equal(
      verifyFiniteGroupGeneratorPlanningArtifact(other, withheld).certificate?.admitted,
      false,
    );
  }
  assert.ok(e.certificate);
  assert.equal(
    verifyFiniteGroupGeneratorPlanningArtifact(r, {
      ...e,
      certificate: { ...e.certificate, selectedImages: model.generatorImages },
    }).status,
    'proof-mismatch',
  );
  const identity = {
    ...r,
    model: { ...model, generatorImages: e.certificate.selectedImages! },
    allowSymmetryProjection: false,
    maximumSquaredHilbertSchmidtChange: { numerator: 0, denominator: 1 },
  };
  const preserved = compileFiniteGroupGeneratorPlanningArtifact(identity);
  assert.equal(preserved.certificate?.metrics.mode, 'original-covariant');
  assert.equal(
    verifyFiniteGroupGeneratorPlanningArtifact(identity, preserved).certificate?.admitted,
    true,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileChargeCanonicalGeneratorPlanningArtifact } from '../src/core/qpu/charge-canonical-generator-planning-artifact.js';
import { verifyChargeCanonicalGeneratorPlanningArtifact } from '../src/core/qpu/charge-canonical-generator-planning-artifact-replay.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent charge-sector census rejects forged two-slot admission', () => {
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
      maximumCoefficientSlots: 2,
      maximumNonzeroCoefficients: 1,
    },
    p = compileChargeCanonicalGeneratorPlanningArtifact(r);
  assert.equal(verifyChargeCanonicalGeneratorPlanningArtifact(r, p).certificate?.admitted, false);
  assert.ok(p.certificate);
  assert.equal(
    verifyChargeCanonicalGeneratorPlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, admitted: true },
    }).status,
    'proof-mismatch',
  );
});

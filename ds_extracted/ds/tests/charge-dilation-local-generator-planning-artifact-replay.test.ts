import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot.js';
import { compileChargeDilationLocalGeneratorPlanningArtifact } from '../src/core/qpu/charge-dilation-local-generator-planning-artifact.js';
import { verifyChargeDilationLocalGeneratorPlanningArtifact } from '../src/core/qpu/charge-dilation-local-generator-planning-artifact-replay.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent microscopic generator resource replay rejects forged insufficient-slot admission', () => {
  const jointUnitary = Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => z(i === j ? 1 : 0)),
    ),
    snapshot = {
      systemCharges: [0, 1],
      environmentCharges: [0, 1],
      jointUnitary,
      environmentInitialState: [
        [z(1), z(0)],
        [z(0), z(0)],
      ],
      maxIntegerBits: 128,
    },
    snapshotProof = certifyChargeConservingDilationChannelSnapshot(snapshot),
    jointUnitaryDerivative = Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => z(0, i === j ? (i < 2 ? -1 : 1) : 0)),
    ),
    r = {
      dilation: { snapshot, snapshotProof, jointUnitaryDerivative },
      canonicalCaps: {
        requireChargeCovariance: true,
        requireInstantaneousPositiveSemidefinite: true,
        maximumCoefficientSlots: 2,
        maximumNonzeroCoefficients: 0,
      },
    },
    p = compileChargeDilationLocalGeneratorPlanningArtifact(r);
  assert.equal(
    verifyChargeDilationLocalGeneratorPlanningArtifact(r, p).certificate?.admitted,
    false,
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyChargeDilationLocalGeneratorPlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, admitted: true },
    }).status,
    'proof-mismatch',
  );
});

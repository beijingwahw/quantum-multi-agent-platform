import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot.js';
import { compileChargeDilationLocalGeneratorPlanningArtifact } from '../src/core/qpu/charge-dilation-local-generator-planning-artifact.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('derived exact local Hamiltonian has zero dissipator and fits three charge slots', () => {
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
        maximumCoefficientSlots: 3,
        maximumNonzeroCoefficients: 0,
      },
    };
  assert.equal(compileChargeDilationLocalGeneratorPlanningArtifact(r).certificate?.admitted, true);
  assert.equal(
    compileChargeDilationLocalGeneratorPlanningArtifact({
      ...r,
      canonicalCaps: { ...r.canonicalCaps, maximumCoefficientSlots: 2 },
    }).certificate?.admitted,
    false,
  );
});

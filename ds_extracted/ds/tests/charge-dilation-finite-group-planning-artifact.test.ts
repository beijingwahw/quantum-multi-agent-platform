import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot.js';
import { compileChargeDilationFiniteGroupPlanningArtifact } from '../src/core/qpu/charge-dilation-finite-group-planning-artifact.js';
import { verifyChargeDilationFiniteGroupPlanningArtifact } from '../src/core/qpu/charge-dilation-finite-group-planning-artifact-replay.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('derived instantaneous dilation generator is symmetrized only under explicit bounded projection, never replaced silently', () => {
  const snapshot = {
    systemCharges: [0, 1],
    environmentCharges: [0, 1],
    jointUnitary: Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => z(i === j ? 1 : 0)),
    ),
    environmentInitialState: [
      [z(1), z(0)],
      [z(0), z(0)],
    ],
    maxIntegerBits: 128,
  };
  const r = {
    dilation: {
      snapshot,
      snapshotProof: certifyChargeConservingDilationChannelSnapshot(snapshot),
      jointUnitaryDerivative: Array.from({ length: 4 }, (_, i) =>
        Array.from({ length: 4 }, (_, j) => z(0, i === j ? (i < 2 ? -1 : 1) : 0)),
      ),
    },
    symmetry: [
      {
        id: 'I',
        matrix: [
          [z(1), z(0)],
          [z(0), z(1)],
        ],
      },
      {
        id: 'X',
        matrix: [
          [z(0), z(1)],
          [z(1), z(0)],
        ],
      },
    ],
    projectionCaps: {
      allowSymmetryProjection: true,
      requireInstantaneousGksl: true,
      maximumSquaredHilbertSchmidtChange: { numerator: 8, denominator: 1 },
    },
  };
  const e = compileChargeDilationFiniteGroupPlanningArtifact(r);
  assert.equal(e.certificate?.admitted, true);
  assert.equal(verifyChargeDilationFiniteGroupPlanningArtifact(r, e).certificate?.admitted, true);
  assert.deepEqual(
    e.certificate?.projectionProof.certificate?.metrics.squaredHilbertSchmidtChange,
    { numerator: '8', denominator: '1' },
  );
  const denied = { ...r, projectionCaps: { ...r.projectionCaps, allowSymmetryProjection: false } };
  assert.equal(
    verifyChargeDilationFiniteGroupPlanningArtifact(
      denied,
      compileChargeDilationFiniteGroupPlanningArtifact(denied),
    ).certificate?.admitted,
    false,
  );
  assert.equal(verifyChargeDilationFiniteGroupPlanningArtifact(denied, e).status, 'proof-mismatch');
  assert.ok(e.certificate);
  const forged = { ...e, certificate: { ...e.certificate, artifactDigest: '0'.repeat(64) } };
  assert.equal(verifyChargeDilationFiniteGroupPlanningArtifact(r, forged).status, 'proof-mismatch');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot.js';
import { certifyChargeDilationTimeLocalGenerator } from '../src/research/charge-dilation-time-local-generator.js';
import { verifyChargeDilationTimeLocalGenerator } from '../src/research/charge-dilation-time-local-generator-replay.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent right tangent and both inverse products verify local generator, altered matrix rejected', () => {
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
    r = { snapshot, snapshotProof, jointUnitaryDerivative },
    p = certifyChargeDilationTimeLocalGenerator(r);
  assert.equal(
    verifyChargeDilationTimeLocalGenerator(r, p).status,
    'verified-charge-dilation-time-local-generator',
  );
  assert.ok(p.certificate);
  const inverse = p.certificate.inverseReducedSuperoperator.map((row) =>
    row.map((x) => ({ ...x })),
  );
  inverse[0]![0] = z(2);
  assert.equal(
    verifyChargeDilationTimeLocalGenerator(r, {
      ...p,
      certificate: { ...p.certificate, inverseReducedSuperoperator: inverse },
    }).status,
    'proof-mismatch',
  );
});

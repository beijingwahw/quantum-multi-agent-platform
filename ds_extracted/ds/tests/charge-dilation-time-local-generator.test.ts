import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot.js';
import { certifyChargeDilationTimeLocalGenerator } from '../src/research/charge-dilation-time-local-generator.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('identity dilation with local Z tangent produces exact Hamiltonian generator, while reset channel is singular', () => {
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
  assert.equal(p.status, 'certified-charge-dilation-time-local-generator');
  assert.deepEqual(p.certificate?.generatorImages[1]?.[0]?.[1], {
    realNumerator: '0',
    imaginaryNumerator: '-2',
    denominator: '1',
  });
  const reset = {
    ...snapshot,
    jointUnitary: Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => z(i === [0, 2, 1, 3][j] ? 1 : 0)),
    ),
  };
  assert.equal(
    certifyChargeDilationTimeLocalGenerator({
      snapshot: reset,
      snapshotProof: certifyChargeConservingDilationChannelSnapshot(reset),
      jointUnitaryDerivative: jointUnitaryDerivative.map((row) => row.map(() => z(0))),
    }).status,
    'charge-dilation-reduced-channel-singular-withheld',
  );
});

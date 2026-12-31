import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('charge-preserving SWAP with charge-invariant environment yields covariant reset snapshot; coherent reset breaks covariance', () => {
  const U = Array.from({ length: 4 }, (_, i) =>
      Array.from({ length: 4 }, (_, j) => z(i === [0, 2, 1, 3][j] ? 1 : 0)),
    ),
    r = {
      systemCharges: [0, 1],
      environmentCharges: [0, 1],
      jointUnitary: U,
      environmentInitialState: [
        [z(1), z(0)],
        [z(0), z(0)],
      ],
      maxIntegerBits: 128,
    },
    p = certifyChargeConservingDilationChannelSnapshot(r);
  assert.equal(p.certificate?.reducedChannelChargeCovariant, true);
  assert.equal(p.certificate?.snapshotCptpFromDeclaredDilation, true);
  const coherent = [
    [z(1, 0, 2), z(1, 0, 2)],
    [z(1, 0, 2), z(1, 0, 2)],
  ];
  assert.equal(
    certifyChargeConservingDilationChannelSnapshot({ ...r, environmentInitialState: coherent })
      .certificate?.reducedChannelChargeCovariant,
    false,
  );
});

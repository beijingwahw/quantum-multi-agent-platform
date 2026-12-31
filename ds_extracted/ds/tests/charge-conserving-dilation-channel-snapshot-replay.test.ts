import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot.js';
import { verifyChargeConservingDilationChannelSnapshot } from '../src/research/charge-conserving-dilation-channel-snapshot-replay.js';
const z = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent environment-block contraction verifies covariant SWAP reset and rejects altered image', () => {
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
  assert.equal(
    verifyChargeConservingDilationChannelSnapshot(r, p).certificate?.reducedChannelChargeCovariant,
    true,
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyChargeConservingDilationChannelSnapshot(r, {
      ...p,
      certificate: { ...p.certificate, reducedChannelChargeCovariant: false },
    }).status,
    'proof-mismatch',
  );
});

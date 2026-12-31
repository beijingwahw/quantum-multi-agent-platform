import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorCoherentRecoveryOrderComparison } from '../src/research/shor-coherent-recovery-order-comparison.js';
test('matched simplified conventional and decode-first source fault coefficient decreases exactly by 1067/1709', () => {
  const p = certifyShorCoherentRecoveryOrderComparison({
    cancelAdjacentOuterHadamards: true,
    maxIntegerBits: 128,
    maxConventionalFaultPatterns: 1437,
    maxDecodeFirstFaultPatterns: 381,
  });
  assert.equal(p.status, 'certified-matched-Shor-coherent-recovery-order-comparison');
  assert.deepEqual(p.certificate?.relativeFirstOrderCoefficientDecrease, {
    numerator: '1067',
    denominator: '1709',
  });
  assert.equal(p.certificate?.hardwareArchitectureSuperiorityEstablished, false);
  assert.deepEqual(p.certificate?.sourceRecoveryCcX, { conventional: 12, decodeFirst: 4 });
});

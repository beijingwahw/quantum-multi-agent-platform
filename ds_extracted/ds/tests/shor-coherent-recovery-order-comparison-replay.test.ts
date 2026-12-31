import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorCoherentRecoveryOrderComparison } from '../src/research/shor-coherent-recovery-order-comparison.js';
import { verifyShorCoherentRecoveryOrderComparison } from '../src/research/shor-coherent-recovery-order-comparison-replay.js';
test('independent matched recovery-order replay preserves source-specific model boundaries', () => {
  const r = {
      cancelAdjacentOuterHadamards: true,
      maxIntegerBits: 128,
      maxConventionalFaultPatterns: 1437,
      maxDecodeFirstFaultPatterns: 381,
    },
    p = certifyShorCoherentRecoveryOrderComparison(r),
    v = verifyShorCoherentRecoveryOrderComparison(r, p);
  assert.equal(v.status, 'verified-matched-Shor-coherent-recovery-order-comparison');
  assert.deepEqual(v.certificate?.relativeFirstOrderCoefficientDecrease, {
    numerator: '1067',
    denominator: '1709',
  });
  const bad = structuredClone(p);
  bad.certificate!.relativeFirstOrderCoefficientDecrease.numerator = '1709';
  assert.equal(verifyShorCoherentRecoveryOrderComparison(r, bad).status, 'proof-mismatch');
  assert.equal(
    verifyShorCoherentRecoveryOrderComparison({ ...r, cancelAdjacentOuterHadamards: false }, p)
      .status,
    'proof-mismatch',
  );
});

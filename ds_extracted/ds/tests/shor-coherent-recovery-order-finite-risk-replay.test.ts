import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorCoherentRecoveryOrderComparison } from '../src/research/shor-coherent-recovery-order-comparison.js';
import { certifyShorCoherentRecoveryOrderFiniteRisk } from '../src/research/shor-coherent-recovery-order-finite-risk.js';
import { verifyShorCoherentRecoveryOrderFiniteRisk } from '../src/research/shor-coherent-recovery-order-finite-risk-replay.js';
const comparisonRequest = {
  cancelAdjacentOuterHadamards: true,
  maxIntegerBits: 128,
  maxConventionalFaultPatterns: 1437,
  maxDecodeFirstFaultPatterns: 381,
};
const comparisonProof = certifyShorCoherentRecoveryOrderComparison(comparisonRequest);
const r = {
  comparisonRequest,
  comparisonProof,
  maxIntegerBits: 2048,
  uniformLocationFaultProbability: { numerator: 1, denominator: 1000 },
};
test('independent location response recurrence establishes strict finite-risk ordering, rejects forged claim', () => {
  const p = certifyShorCoherentRecoveryOrderFiniteRisk(r),
    v = verifyShorCoherentRecoveryOrderFiniteRisk(r, p);
  assert.equal(v.status, 'verified-matched-Shor-finite-risk-comparison');
  assert.equal(v.certificate?.ordering, 'decode-first-strictly-lower');
  const bad = structuredClone(p);
  bad.certificate!.ordering = 'conventional-strictly-lower';
  assert.equal(verifyShorCoherentRecoveryOrderFiniteRisk(r, bad).status, 'proof-mismatch');
  const r2 = { ...r, uniformLocationFaultProbability: { numerator: 1, denominator: 1 } },
    q = certifyShorCoherentRecoveryOrderFiniteRisk(r2);
  assert.equal(
    verifyShorCoherentRecoveryOrderFiniteRisk(r2, q).certificate?.ordering,
    'intervals-overlap',
  );
});

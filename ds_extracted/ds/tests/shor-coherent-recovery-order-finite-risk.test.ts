import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyShorCoherentRecoveryOrderComparison } from '../src/research/shor-coherent-recovery-order-comparison.js';
import { certifyShorCoherentRecoveryOrderFiniteRisk } from '../src/research/shor-coherent-recovery-order-finite-risk.js';
const comparisonRequest = {
  cancelAdjacentOuterHadamards: true,
  maxIntegerBits: 128,
  maxConventionalFaultPatterns: 1437,
  maxDecodeFirstFaultPatterns: 381,
};
const comparisonProof = certifyShorCoherentRecoveryOrderComparison(comparisonRequest);
const r = { comparisonRequest, comparisonProof, maxIntegerBits: 2048 };
test('finite exact risk intervals establish strict model ordering at p=1/1000 but not at p=1', () => {
  const p = certifyShorCoherentRecoveryOrderFiniteRisk({
    ...r,
    uniformLocationFaultProbability: { numerator: 1, denominator: 1000 },
  });
  assert.equal(p.status, 'certified-matched-Shor-finite-risk-comparison');
  assert.equal(p.certificate?.ordering, 'decode-first-strictly-lower');
  assert.equal(p.certificate?.conventional.locations, 79);
  assert.equal(p.certificate?.decodeFirst.locations, 15);
  assert.equal(
    certifyShorCoherentRecoveryOrderFiniteRisk({
      ...r,
      uniformLocationFaultProbability: { numerator: 1, denominator: 1 },
    }).certificate?.ordering,
    'intervals-overlap',
  );
});

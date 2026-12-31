import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateNativeGateBreakEven,
  type LogicalFailureArm,
  type NativeGateBreakEvenStudy,
} from '../src/research/native-gate-break-even.js';
const contextId = 'program/code-d5/decoder/erasure/epoch/idle-noise';
const arm = (
  executionId: string,
  logicalFailures: number,
  physicalFaultProbability: number,
  trials = 100_000,
): LogicalFailureArm => ({
  contextId,
  executionId,
  evidenceOrigin: 'simulated',
  trials,
  logicalFailures,
  physicalFaultProbability,
  entanglingOperations: 100,
  auxiliaryOperations: 20,
  rydbergExposureTicks: 1000,
});
const study: NativeGateBreakEvenStudy = {
  contextId,
  confidence: 0.95,
  reference: arm('reference', 1000, 0.02),
  nativeCandidates: [
    {
      ...arm('native-low', 500, 0.02),
      entanglingOperations: 60,
      auxiliaryOperations: 10,
      rydbergExposureTicks: 1600,
    },
    arm('native-high', 1500, 0.03),
  ],
};

test('establishes a discrete conditional crossing bracket without equating fewer gates to fewer errors', () => {
  const result = evaluateNativeGateBreakEven(study);
  assert.deepEqual(
    result.findings.map((f) => f.status),
    ['supported-better', 'supported-worse'],
  );
  assert.deepEqual(result.observedBracket, { betterRatio: 1, worseRatio: 1.5 });
  assert.equal(result.quantumAdvantageClaimAllowed, false);
  assert.equal(result.findings[0]?.entanglingOperationDelta, -40);
  assert.equal(result.findings[0]?.exposureTickDelta, 600);
  const inconclusive = evaluateNativeGateBreakEven({
    ...study,
    nativeCandidates: [{ ...study.nativeCandidates[0]!, logicalFailures: 1001 }],
  });
  assert.equal(inconclusive.findings[0]?.status, 'inconclusive');
  assert.equal(inconclusive.observedBracket, null);
});

test('handles rare failures and zero failure counts without reporting a zero upper bound', () => {
  const r = evaluateNativeGateBreakEven({
    contextId,
    confidence: 0.95,
    reference: arm('r', 0, 0.01, 1_000_000),
    nativeCandidates: [arm('n', 50, 0.02, 1_000_000)],
  });
  const expected = -Math.expm1(-Math.log(4 / 0.05) / 1_000_000);
  assert.equal(r.referenceInterval.lower, 0);
  assert.ok(
    r.referenceInterval.upper >= expected && r.referenceInterval.upper < expected * 1.000001,
  );
  assert.equal(r.findings[0]?.status, 'supported-worse');
  const all = evaluateNativeGateBreakEven({
    contextId,
    confidence: 0.95,
    reference: arm('r', 100, 0.01, 100),
    nativeCandidates: [arm('n', 99, 0.02, 100)],
  });
  assert.equal(all.referenceInterval.upper, 1);
  assert.ok(all.referenceInterval.lower > 0 && all.referenceInterval.lower < 1);
});

test('does not interpolate when supported evidence reverses the monotone order', () => {
  const r = evaluateNativeGateBreakEven({
    ...study,
    nativeCandidates: [arm('low-worse', 1500, 0.02), arm('high-better', 500, 0.03)],
  });
  assert.equal(r.inconsistentWithMonotoneOrdering, true);
  assert.equal(r.observedBracket, null);
});

test('requires matched context and origin, unique executions, equal trial budgets and valid physical/resource domains', () => {
  const candidate = study.nativeCandidates[0]!;
  for (const altered of [
    { ...candidate, contextId: 'other' },
    { ...candidate, evidenceOrigin: 'measured' as const },
    { ...candidate, executionId: study.reference.executionId },
    { ...candidate, trials: 100001 },
    { ...candidate, logicalFailures: -1 },
    { ...candidate, physicalFaultProbability: 2 },
    { ...candidate, rydbergExposureTicks: -1 },
  ]) {
    assert.throws(() => evaluateNativeGateBreakEven({ ...study, nativeCandidates: [altered] }));
  }
  assert.throws(
    () =>
      evaluateNativeGateBreakEven({
        ...study,
        reference: { ...study.reference, physicalFaultProbability: 0 },
      }),
    /positive/,
  );
  assert.throws(
    () =>
      evaluateNativeGateBreakEven({
        ...study,
        nativeCandidates: [candidate, { ...candidate, executionId: 'other' }],
      }),
    /ratio/,
  );
});

function binomial(n: number, k: number, p: number): number {
  let coefficient = 1;
  for (let i = 1; i <= k; i++) coefficient *= (n - i + 1) / i;
  return coefficient * p ** k * (1 - p) ** (n - k);
}

test('independently enumerates finite-sample coverage across rare, central and near-certain Bernoulli cases', () => {
  for (const n of [12, 40])
    for (const p of [0.001, 0.01, 0.05, 0.2, 0.5, 0.85, 0.99, 0.999]) {
      let miss = 0;
      for (let k = 0; k <= n; k++) {
        const r = evaluateNativeGateBreakEven({
          contextId,
          confidence: 0.95,
          reference: arm('r', k, 0.01, n),
          nativeCandidates: [arm('n', 0, 0.02, n)],
        });
        const interval = r.referenceInterval;
        if (p < interval.lower || p > interval.upper) miss += binomial(n, k, p);
      }
      assert.ok(miss <= 0.025 + 1e-12, `n=${n},p=${p},miss=${miss}`);
    }
});

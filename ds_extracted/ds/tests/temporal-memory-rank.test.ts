import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditTemporalMemoryRank as f,
  planTemporalMemoryRankShots,
  constructIdealTemporalBellPairStatistics,
  constructIdealBilocalParityStatistics,
  auditTemporalBilocalParity,
} from '../src/research/temporal-memory-rank.js';
const assumptions = {
  twoLevelMemories: true,
  memoryOnlyCommunication: true,
  independentDevices: true,
  fixedCentralMeasurement: true,
  independentRuns: true,
  fixedStrategy: true,
  validTwoLevelRealizationDeclared: true,
};
function table(n: number, num: number, den: number, mult = 1) {
  const A = 1 << n,
    B = 4,
    pairs: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
  return Array.from({ length: A }, (_, x) =>
    Array.from({ length: A * B }, (_, i) => {
      const a = Math.floor(i / B),
        b = i % B,
        zSign = b & 1 ? -1 : 1,
        xSign = b & 2 ? -1 : 1;
      let s = 0;
      for (const [u, v] of pairs)
        if (((x >> u) & 1) === ((x >> v) & 1))
          s += (((a >> u) & 1) === ((a >> v) & 1) ? 1 : -1) * ((x >> u) & 1 ? xSign : zSign);
      return mult * (pairs.length * den * den + num * num * s);
    }),
  );
}
const ratio = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('nonzero ideal visibility rank certifies every memory, zero visibility cannot', () => {
  for (const links of [2, 3, 4]) {
    const a = f({
      links,
      centralOutcomes: 4,
      weights: table(links, 3, 10),
      assumptions,
      mode: 'exact-distribution',
    });
    assert.equal(a.exactMinimumQuantumMemories, links);
    assert.ok(a.results.every((r) => r.empiricalOrExactRank === 3));
    const z = f({
      links,
      centralOutcomes: 4,
      weights: table(links, 0, 1),
      assumptions,
      mode: 'exact-distribution',
    });
    assert.equal(z.exactMinimumQuantumMemories, 0);
    assert.ok(z.results.every((r) => r.empiricalOrExactRank === 1));
  }
});
test('empirical rank is not a certificate without adequate shot count and device declarations', () => {
  const r = {
    links: 2,
    centralOutcomes: 4,
    weights: table(2, 3, 10),
    assumptions,
    mode: 'independent-shot-counts' as const,
    failureProbability: { numerator: 1, denominator: 1000 },
  };
  const low = f(r);
  assert.equal(low.conditionallyCertifiedQuantumMemories, 0);
  assert.ok(low.results.every((x) => x.empiricalOrExactRank === 3));
  assert.equal(low.exactMinimumQuantumMemories, null);
  const high = f({ ...r, weights: table(2, 3, 10, 100000) });
  assert.equal(high.conditionallyCertifiedQuantumMemories, 2);
  assert.ok(
    high.results.every(
      (x) =>
        ratio(x.thirdSingularValueSquaredLower) > ratio(high.commonSingularValueErrorUpper!) ** 2,
    ),
  );
  assert.equal(
    f({
      ...r,
      weights: table(2, 3, 10, 100000),
      assumptions: { ...assumptions, independentDevices: false },
    }).conditionallyCertifiedQuantumMemories,
    0,
  );
});
test('bilocal drift leakage tightens not relaxes rank confidence gate', () => {
  const r = {
    links: 2,
    centralOutcomes: 4,
    weights: table(2, 3, 10, 100000),
    assumptions,
    mode: 'independent-shot-counts' as const,
    failureProbability: { numerator: 1, denominator: 1000 },
  };
  const a = f(r),
    b = f({
      ...r,
      bilocalImperfections: {
        drift: { numerator: 1, denominator: 10 },
        leakage: { numerator: 0, denominator: 1 },
      },
    });
  assert.ok(ratio(b.commonSingularValueErrorUpper!) > ratio(a.commonSingularValueErrorUpper!));
  assert.equal(b.conditionallyCertifiedQuantumMemories, 0);
});
test('claimed exact independent links do not certify a table with inconsistent outer marginals', () => {
  const weights = table(2, 3, 10);
  weights[0]![0]! += 1;
  weights[0]![4]!--;
  const a = f({ links: 2, centralOutcomes: 4, weights, assumptions, mode: 'exact-distribution' });
  assert.equal(a.exactOuterMarginalsConsistent, false);
  assert.equal(a.assumptionsSufficient, false);
  assert.equal(a.exactMinimumQuantumMemories, null);
});
test('exact inertia bisection tightly encloses the published ideal bilocal third singular value squared', () => {
  const a = f({
    links: 2,
    centralOutcomes: 4,
    weights: table(2, 3, 10),
    assumptions,
    mode: 'exact-distribution',
  });
  for (const link of a.results) {
    const expected = (0.3 ** 2 / 4) ** 2,
      lower = ratio(link.thirdSingularValueSquaredLower);
    assert.ok(lower <= expected + 1e-15 && expected - lower < 1 / 2 ** 40 + 1e-15);
    assert.ok(link.positiveEigenvaluesAtLowerBound >= 3);
  }
});
test('exact minimum count also requires declared valid two-level realization, not just rank', () => {
  const a = f({
    links: 2,
    centralOutcomes: 4,
    weights: table(2, 3, 10),
    assumptions: { ...assumptions, validTwoLevelRealizationDeclared: false },
    mode: 'exact-distribution',
  });
  assert.equal(a.conditionallyCertifiedQuantumMemories, 2);
  assert.equal(a.exactMinimumQuantumMemories, null);
});
test('exact shot planner inverts conditional finite-sample rank inequality and detects drift-limited target', () => {
  const ideal = f({
    links: 2,
    centralOutcomes: 4,
    weights: table(2, 3, 10),
    assumptions,
    mode: 'exact-distribution',
  });
  const target = ideal.results[0]!.thirdSingularValueSquaredLower;
  const r = {
    links: 2,
    requiredObservedThirdSingularValueSquaredLower: target,
    failureProbability: { numerator: 1, denominator: 1000 },
    maxShotsPerSetting: 1000000000,
  };
  const a = planTemporalMemoryRankShots(r);
  assert.equal(a.status, 'minimum-equal-shots-for-declared-bound');
  const N = Number(a.requiredShotsPerSetting);
  assert.equal(Number(a.requiredTotalShots), 4 * N);
  const countScale = Math.ceil(N / 1600) + 2;
  const verified = f({
    links: 2,
    centralOutcomes: 4,
    weights: table(2, 3, 10, countScale),
    assumptions,
    mode: 'independent-shot-counts',
    failureProbability: r.failureProbability,
  });
  assert.equal(verified.conditionallyCertifiedQuantumMemories, 2);
  assert.equal(
    planTemporalMemoryRankShots({ ...r, maxShotsPerSetting: N - 1 }).status,
    'shot-cap-insufficient',
  );
  assert.equal(
    planTemporalMemoryRankShots({
      ...r,
      bilocalImperfections: {
        leakage: { numerator: 1, denominator: 10 },
        drift: { numerator: 0, denominator: 1 },
      },
    }).status,
    'declared-singular-target-too-small-for-imperfection-margin',
  );
});

test('ideal fixed central pair mixture reveals every positive-visibility connected qubit but not unmeasured memory', () => {
  const a = constructIdealTemporalBellPairStatistics({
    links: 3,
    visibilityNumerators: [3, 3, 3],
    visibilityDenominator: 10,
  });
  assert.deepEqual(a.weights, table(3, 3, 10));
  assert.equal(f(a).exactMinimumQuantumMemories, 3);
  const b = constructIdealTemporalBellPairStatistics({
    links: 3,
    visibilityNumerators: [3, 3, 3],
    visibilityDenominator: 10,
    pairWeights: [{ first: 0, second: 1, weight: 1 }],
  });
  const cert = f(b);
  assert.equal(cert.exactMinimumQuantumMemories, 2);
  assert.equal(cert.results[2]!.empiricalOrExactRank, 1);
  const c = constructIdealTemporalBellPairStatistics({
    links: 3,
    visibilityNumerators: [3, 5, 0],
    visibilityDenominator: 10,
  });
  assert.equal(f(c).exactMinimumQuantumMemories, 2);
  assert.throws(
    () =>
      constructIdealTemporalBellPairStatistics({
        links: 3,
        visibilityNumerators: [3, 5, 0],
        visibilityDenominator: 10,
        pairWeights: [
          { first: 0, second: 1, weight: 1 },
          { first: 0, second: 1, weight: 2 },
        ],
      }),
    /Invalid fixed Bell/,
  );
});
test('shot planner rejects a target exceeding the data trace budget', () => {
  assert.throws(
    () =>
      planTemporalMemoryRankShots({
        links: 2,
        requiredObservedThirdSingularValueSquaredLower: { numerator: '2', denominator: '1' },
        failureProbability: { numerator: 1, denominator: 100 },
        maxShotsPerSetting: 100000,
      }),
    /trace limit/,
  );
});

test('symmetric rational bilocal parity certificate reaches 7/5 and contrasts low-visibility rank', () => {
  const r = {
    visibilityNumerators: [1, 1] as const,
    visibilityDenominator: 1,
    zNumerator: 3,
    xNumerator: 4,
    axisDenominator: 5,
  };
  const ideal = constructIdealBilocalParityStatistics(r),
    a = auditTemporalBilocalParity(ideal);
  assert.equal(a.conditionallyCertifiesBothMemories, true);
  assert.ok(Math.abs(ratio(a.starWitnessLower) - 1.4) < 1e-6);
  const low = constructIdealBilocalParityStatistics({
    ...r,
    visibilityNumerators: [3, 3],
    visibilityDenominator: 10,
  });
  assert.equal(auditTemporalBilocalParity(low).conditionallyCertifiesBothMemories, false);
  assert.equal(f(low).exactMinimumQuantumMemories, 2);
  const shots = {
    ...ideal,
    mode: 'independent-shot-counts' as const,
    weights: ideal.weights.map((x) => x.map((w) => w * 1000)),
    failureProbability: { numerator: 1, denominator: 1000 },
  };
  assert.equal(auditTemporalBilocalParity(shots).conditionallyCertifiesBothMemories, true);
  assert.equal(
    auditTemporalBilocalParity({
      ...shots,
      bilocalImperfections: {
        leakage: { numerator: 1, denominator: 10 },
        drift: { numerator: 1, denominator: 10 },
      },
    }).conditionallyCertifiesBothMemories,
    false,
  );
});
test('biased classical input messages reach raw star value two but cannot pass bias-aware quantum test', () => {
  const weights = Array.from({ length: 4 }, (_, x) =>
    Array.from({ length: 16 }, (_, i) => (i === (x === 1 || x === 2 ? 2 : 0) ? 1 : 0)),
  );
  const a = auditTemporalBilocalParity({
    links: 2,
    centralOutcomes: 4,
    weights,
    assumptions,
    mode: 'exact-distribution',
  });
  assert.deepEqual(a.starWitnessLower, { numerator: '2', denominator: '1' });
  assert.deepEqual(a.classicalBitBoundUpper, { numerator: '2', denominator: '1' });
  assert.equal(a.conditionallyCertifiesBothMemories, false);
});

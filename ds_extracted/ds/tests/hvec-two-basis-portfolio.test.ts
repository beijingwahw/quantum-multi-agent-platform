import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planHvecTwoBasisPortfolio,
  type HvecTwoBasisPortfolioRequest,
} from '../src/research/hvec-two-basis-portfolio.js';
const r: HvecTwoBasisPortfolioRequest = {
  noiseContextId: 'p03',
  homogeneousSite: { i: 97, x: 1, y: 1, z: 1, denominator: 100 },
  candidateDistances: [1, 3, 5, 7, 9],
  totalRawExecutions: 200_000_000,
  xBasisExecutions: 100_000_000,
  maxPhysicalQubits: 10,
  maxControlledHadamardsPerRun: 18,
  confidenceFailure: { numerator: 5, denominator: 100 },
  maxTotalAbsoluteObservableError: { numerator: 1, denominator: 2 },
  maxDenominatorBits: 128,
};
const f = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);
test('equal total two-basis shot and resource portfolio selects exact best candidate across all conventional distances', () => {
  const got = planHvecTwoBasisPortfolio(r);
  assert.equal(got.candidates.length, 10);
  assert.equal(got.selected?.method, 'hvec');
  assert.equal(got.selected?.distance, 5);
  assert.equal(got.selected?.totalQubits, 6);
  const vanilla = got.bestResourceFeasibleConventional!;
  assert.equal(vanilla.distance, 1);
  assert.equal(f(vanilla.worstAxisErrorUpper!), 0.040392429);
  for (const c of got.candidates.filter((c) => c.eligible))
    assert.ok(f(got.selected.worstAxisErrorUpper!) <= f(c.worstAxisErrorUpper!));
  assert.equal(got.xBasisExecutions + got.zBasisExecutions, r.totalRawExecutions);
  assert.equal(got.confidenceFamilyCount, 10);
  assert.equal(
    (got.perCandidateAxisConfidenceFailure.numerator /
      got.perCandidateAxisConfidenceFailure.denominator) *
      10,
    0.05,
  );
  assert.equal(got.frontier.length, 4);
});
test('resource restriction and split can change selection; no target hit still exposes best resource-feasible baseline', () => {
  const constrained = planHvecTwoBasisPortfolio({ ...r, maxControlledHadamardsPerRun: 6 });
  assert.equal(constrained.selected?.distance, 3);
  const strict = planHvecTwoBasisPortfolio({
    ...r,
    maxTotalAbsoluteObservableError: { numerator: 1, denominator: 1_000_000 },
  });
  assert.equal(strict.selected, null);
  assert.equal(strict.bestResourceFeasibleConventional?.distance, 1);
  const unequal = planHvecTwoBasisPortfolio({ ...r, xBasisExecutions: 1_000_000 });
  assert.notEqual(unequal.portfolioDigest, constrained.portfolioDigest);
  assert.ok(f(unequal.selected!.xErrorUpper!) > f(unequal.selected!.zErrorUpper!));
});
test('duplicate/even distances, invalid shot split and excessive work are rejected', () => {
  for (const candidateDistances of [[1, 1], [2], [0], [1, 512]])
    assert.throws(() => planHvecTwoBasisPortfolio({ ...r, candidateDistances }), /portfolio/);
  assert.throws(
    () => planHvecTwoBasisPortfolio({ ...r, xBasisExecutions: r.totalRawExecutions }),
    /portfolio/,
  );
  assert.throws(
    () =>
      planHvecTwoBasisPortfolio({
        ...r,
        candidateDistances: Array.from({ length: 64 }, (_, i) => 511 - 2 * i),
      }),
    /portfolio/,
  );
});

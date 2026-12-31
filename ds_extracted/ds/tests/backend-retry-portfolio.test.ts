import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectBackendRetryPortfolio as select,
  type BackendRetryPortfolioRequest,
} from '../src/research/backend-retry-portfolio.js';
const prob = (armId: string, n: number, d = 1) => ({
  armId,
  successNumerator: n,
  successDenominator: d,
});
const base: BackendRetryPortfolioRequest = {
  contextId: 'same-target',
  targetDigest: 'a'.repeat(64),
  evidenceOrigin: 'synthetic',
  arms: [
    { id: 'a', timeTicks: 1, shots: 10, maxAttempts: 5 },
    { id: 'b', timeTicks: 1, shots: 10, maxAttempts: 5 },
  ],
  scenarios: [
    {
      id: 'x',
      weightNumerator: 1,
      weightDenominator: 2,
      probabilities: [prob('a', 1), prob('b', 0)],
    },
    {
      id: 'y',
      weightNumerator: 1,
      weightDenominator: 2,
      probabilities: [prob('a', 0), prob('b', 1)],
    },
  ],
  maxTimeTicks: 2,
  maxShots: 20,
  targetSuccessNumerator: 1,
  targetSuccessDenominator: 1,
  maxWork: 100000,
  maxIntegerBits: 4096,
};
const p = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complementary shared calibration diversifies exactly; averaging before repeated shots is not valid', () => {
  const r = select(base);
  assert.deepEqual(
    r.selected.map((a) => a.attempts),
    [1, 1],
  );
  assert.deepEqual(r.successProbability, p(1));
  assert.deepEqual(r.naiveIndependentMeanSuccess, p(3, 4));
  assert.equal(r.meetsTarget, true);
  const single = select({
    ...base,
    arms: [{ ...base.arms[0]!, maxAttempts: 2 }],
    scenarios: base.scenarios.map((s) => ({ ...s, probabilities: s.probabilities.slice(0, 1) })),
  });
  assert.deepEqual(single.successProbability, p(1, 2));
  assert.equal(single.meetsTarget, false);
});
test('exact fixed portfolio agrees with an independent census across declared two-resource budgets', () => {
  for (let k = 0; k < 40; k++) {
    const r = {
      ...base,
      arms: [
        { id: 'a', timeTicks: 2, shots: 3, maxAttempts: 5 },
        { id: 'b', timeTicks: 3, shots: 2, maxAttempts: 5 },
      ],
      maxTimeTicks: k % 12,
      maxShots: k % 15,
      scenarios: [
        {
          id: 'x',
          weightNumerator: 1,
          weightDenominator: 3,
          probabilities: [prob('a', 1, 4), prob('b', 3, 4)],
        },
        {
          id: 'y',
          weightNumerator: 2,
          weightDenominator: 3,
          probabilities: [prob('a', 2, 3), prob('b', 1, 5)],
        },
      ],
    };
    let max = 0;
    for (let a = 0; a <= 5; a++)
      for (let b = 0; b <= 5; b++)
        if (2 * a + 3 * b <= r.maxTimeTicks && 3 * a + 2 * b <= r.maxShots)
          max = Math.max(
            max,
            1 - (0.75 ** a * 0.25 ** b) / 3 - (2 * ((1 / 3) ** a * 0.8 ** b)) / 3,
          );
    const result = select(r),
      s = result.successProbability;
    assert.ok(Math.abs(Number(s.numerator) / Number(s.denominator) - max) < 1e-12);
  }
  assert.throws(() => select({ ...base, maxWork: 1 }), /work/);
  assert.throws(() => select({ ...base, scenarios: [base.scenarios[0]!] }), /sum to one/);
});

test('canonical exact fractions larger than binary64 integer range retain calibration mass', () => {
  const scale = 1n << 60n;
  const q = {
    ...base,
    scenarios: base.scenarios.map((s) => ({
      ...s,
      weightNumerator: String(scale),
      weightDenominator: String(2n * scale),
    })),
  };
  assert.deepEqual(select(q).successProbability, p(1));
  assert.throws(
    () =>
      select({ ...q, scenarios: [{ ...q.scenarios[0]!, weightNumerator: '01' }, q.scenarios[1]!] }),
    /fraction/,
  );
  assert.throws(() => select({ ...q, maxIntegerBits: 32 }), /fraction/);
});

test('robust scenario criterion does not turn a high posterior average into a reliability guarantee', () => {
  const q: BackendRetryPortfolioRequest = {
    ...base,
    maxTimeTicks: 1,
    maxShots: 10,
    targetSuccessNumerator: 3,
    targetSuccessDenominator: 4,
    scenarios: [
      {
        id: 'common',
        weightNumerator: 9,
        weightDenominator: 10,
        probabilities: [prob('a', 1), prob('b', 4, 5)],
      },
      {
        id: 'rare',
        weightNumerator: 1,
        weightDenominator: 10,
        probabilities: [prob('a', 0), prob('b', 4, 5)],
      },
    ],
  };
  const mean = select(q),
    robust = select({ ...q, criterion: 'worst-positive-weight-scenario' });
  assert.deepEqual(
    mean.selected.map((a) => a.attempts),
    [1, 0],
  );
  assert.deepEqual(mean.successProbability, p(9, 10));
  assert.deepEqual(mean.worstPositiveWeightScenarioSuccess, p(0));
  assert.equal(mean.meetsWorstPositiveWeightScenarioTarget, false);
  assert.deepEqual(
    robust.selected.map((a) => a.attempts),
    [0, 1],
  );
  assert.deepEqual(robust.worstPositiveWeightScenarioSuccess, p(4, 5));
  assert.equal(robust.meetsTarget, true);
});

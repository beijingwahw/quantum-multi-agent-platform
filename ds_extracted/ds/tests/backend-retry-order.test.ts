import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  orderBackendRetryPortfolio as order,
  type BackendRetryOrderRequest,
} from '../src/research/backend-retry-order.js';
const p = (armId: string, successNumerator: number, successDenominator: number) => ({
  armId,
  successNumerator,
  successDenominator,
});
const r: BackendRetryOrderRequest = {
  maxDpStates: 1000,
  maxOrderingWork: 100000,
  portfolio: {
    contextId: 'order',
    targetDigest: 'b'.repeat(64),
    evidenceOrigin: 'synthetic',
    arms: [
      { id: 'a', timeTicks: 1, shots: 1, maxAttempts: 1 },
      { id: 'b', timeTicks: 2, shots: 1, maxAttempts: 1 },
    ],
    scenarios: [
      {
        id: 'x',
        weightNumerator: 1,
        weightDenominator: 1,
        probabilities: [p('a', 1, 2), p('b', 4, 5)],
      },
    ],
    maxTimeTicks: 3,
    maxShots: 2,
    targetSuccessNumerator: 0,
    targetSuccessDenominator: 1,
    maxIntegerBits: 4096,
    maxWork: 100000,
  },
};
const v = (a: { numerator: string; denominator: string }) =>
  Number(a.numerator) / Number(a.denominator);
test('minimum expected cost order stops on success without changing fixed budget reliability', () => {
  const x = order(r);
  assert.deepEqual(
    x.trace.map((t) => t.armId),
    ['a', 'b'],
  );
  assert.equal(v(x.expectedTimeTicks), 2);
  assert.equal(v(x.expectedShots), 1.5);
  assert.equal(v(x.portfolio.successProbability), 0.9);
  assert.throws(() => order({ ...r, maxDpStates: 1 }), /state/);
});
test('shared latent calibration ordering agrees with independent complete permutations', () => {
  for (let k = 0; k < 30; k++) {
    const arms = [
      { id: 'a', timeTicks: 1 + (k % 2), shots: 1, maxAttempts: 2 },
      { id: 'b', timeTicks: 2 + (k % 3), shots: 1, maxAttempts: 2 },
      { id: 'c', timeTicks: 3, shots: 2, maxAttempts: 1 },
    ];
    const probs = [
      [0.2, 0.75, 0.5],
      [0.8, 0.25, 0.7],
    ];
    const result = order({
      ...r,
      portfolio: {
        ...r.portfolio,
        arms,
        scenarios: probs.map((ps, i) => ({
          id: String(i),
          weightNumerator: 1,
          weightDenominator: 2,
          probabilities: ps.map((x, j) => p(arms[j]!.id, Math.round(x * 100), 100)),
        })),
        maxTimeTicks: (k % 10) + 1,
        maxShots: (k % 7) + 1,
      },
    });
    const counts = result.portfolio.selected.map((x) => x.attempts);
    let best = Infinity;
    function go(left: number[], failure: number[], cost: number) {
      if (left.every((x) => x === 0)) {
        best = Math.min(best, cost);
        return;
      }
      for (let i = 0; i < left.length; i++)
        if (left[i]! > 0) {
          left[i]!--;
          go(
            left,
            failure.map((x, s) => x * (1 - probs[s]![i]!)),
            cost + (arms[i]!.timeTicks * (failure[0]! + failure[1]!)) / 2,
          );
          left[i]!++;
        }
    }
    go([...counts], [1, 1], 0);
    assert.ok(Math.abs(v(result.expectedTimeTicks) - best) < 1e-12);
  }
});

test('each reached attempt exposes the posterior after prior failures, including zero-probability branches', () => {
  const x = order({
    ...r,
    portfolio: {
      ...r.portfolio,
      arms: [
        { id: 'a', timeTicks: 1, shots: 1, maxAttempts: 1 },
        { id: 'b', timeTicks: 2, shots: 1, maxAttempts: 1 },
      ],
      scenarios: [
        {
          id: 'x',
          weightNumerator: 1,
          weightDenominator: 2,
          probabilities: [p('a', 1, 1), p('b', 0, 1)],
        },
        {
          id: 'y',
          weightNumerator: 1,
          weightDenominator: 2,
          probabilities: [p('a', 0, 1), p('b', 1, 1)],
        },
      ],
    },
  });
  assert.deepEqual(
    x.trace.map((t) => t.armId),
    ['a', 'b'],
  );
  assert.equal(v(x.trace[0]!.conditionalSuccess!), 0.5);
  assert.equal(v(x.trace[1]!.conditionalSuccess!), 1);
  assert.deepEqual(
    x.trace[1]!.posteriorAfterPriorFailures?.map((t) => v(t.probability)),
    [0, 1],
  );
});

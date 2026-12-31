import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditFiniteCostCodebook as audit,
  optimizeFiniteCostCodebook as optimize,
  type FiniteCostChannelModel,
} from '../src/research/finite-cost-codebook.js';
const model: FiniteCostChannelModel = {
  rows: [
    [1, 0],
    [1, 1],
  ],
  inputCosts: [0, 1],
  costCap: { numerator: 1, denominator: 3 },
  costMode: 'maximal',
  maxIntegerBits: 128,
  maxWork: 100000,
};
const number = (p: { numerator: string; denominator: string }) =>
  Number(p.numerator) / Number(p.denominator);
test('finite Z-channel demonstrates a real average-cost advantage at short length, not an asymptotic exponent claim', () => {
  const maximal = optimize({ ...model, blocklength: 3, messages: 2, maxCodebooks: 1000 });
  const average = optimize({
    ...model,
    costMode: 'average',
    blocklength: 3,
    messages: 2,
    maxCodebooks: 1000,
  });
  assert.equal(maximal.status, 'optimal');
  assert.equal(average.status, 'optimal');
  assert.equal(number(maximal.bestAverageError), 1 / 4);
  assert.equal(number(average.bestAverageError), 1 / 8);
  const result = audit({ ...model, costMode: 'average', codewords: average.bestCodebook });
  assert.deepEqual(result.averageError, average.bestAverageError);
  assert.equal(audit({ ...model, codewords: average.bestCodebook }).status, 'cost-infeasible');
});
test('uniform ML error is tie independent, while first-message tie policy can have worse individual error', () => {
  const result = audit({
    ...model,
    rows: [
      [1, 1],
      [1, 1],
    ],
    inputCosts: [0, 0],
    codewords: [[0], [1]],
  });
  assert.equal(number(result.averageError!), 0.5);
  assert.equal(number(result.tieOrderedWorstMessageError!), 1);
  assert.equal(result.status, 'evaluated');
});
test('32 independent direct binary finite codebook censuses verify exact optima for both cost modes', () => {
  let seed = 6123;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const words = [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ];
  for (let trial = 0; trial < 32; trial++) {
    const rows = [
        [1 + random(8), 1 + random(8)],
        [1 + random(8), 1 + random(8)],
      ],
      M = 2 + random(2),
      cap = random(3);
    const costMode = trial % 2 === 0 ? 'maximal' : 'average';
    const input: FiniteCostChannelModel = {
      ...model,
      rows,
      costMode,
      costCap: { numerator: cap, denominator: 2 },
    };
    let best = Infinity;
    for (let mask = 0; mask < 16; mask++) {
      const code = words.filter((_, i) => (mask & (1 << i)) !== 0);
      if (code.length !== M) continue;
      const costs = code.map((w) => w[0]! + w[1]!);
      if (
        costMode === 'maximal'
          ? costs.some((c) => c > cap)
          : costs.reduce((a, b) => a + b, 0) > cap * M
      )
        continue;
      const correct =
        words.reduce(
          (sum, out) =>
            sum +
            Math.max(
              ...code.map((word) =>
                word.reduce(
                  (p, x, i) => (p * rows[x]![out[i]!]!) / (rows[x]![0]! + rows[x]![1]!),
                  1,
                ),
              ),
            ),
          0,
        ) / M;
      best = Math.min(best, 1 - correct);
    }
    const result = optimize({ ...input, blocklength: 2, messages: M, maxCodebooks: 1000 });
    if (!Number.isFinite(best)) {
      assert.equal(result.status, 'cost-infeasible');
      continue;
    }
    assert.equal(result.status, 'optimal');
    assert.ok(Math.abs(number(result.bestAverageError) - best) < 1e-12);
    assert.deepEqual(
      audit({ ...input, codewords: result.bestCodebook }).averageError,
      result.bestAverageError,
    );
  }
});
test('bounded searches and work caps are explicit, with no fabricated error for unevaluated codebook', () => {
  const bounded = optimize({
    ...model,
    costMode: 'average',
    blocklength: 3,
    messages: 2,
    maxCodebooks: 1,
  });
  assert.equal(bounded.status, 'bounded');
  assert.equal(bounded.visited, 1);
  assert.equal(number(bounded.lowerAverageError), 0);
  assert.equal(
    audit({
      ...model,
      codewords: [
        [0, 0, 0],
        [0, 0, 1],
      ],
      maxWork: 1,
    }).status,
    'work-budget-exhausted',
  );
  assert.equal(
    optimize({ ...model, blocklength: 3, messages: 2, maxCodebooks: 100, maxWork: 1 }).status,
    'budget-exhausted-no-candidate',
  );
  assert.throws(() => audit({ ...model, codewords: [[0], [0]] }), /distinct/);
});

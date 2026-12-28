import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyOracleBlockCode,
  optimalUniformOracleGateTree,
} from '../src/research/random-oracle-code-gate.js';
test('balanced complementary code hides one-bit membership; a biased pattern refutes the stronger condition', () => {
  const good = certifyOracleBlockCode({
    code: ['0011', '1100'],
    ell: 2,
    alphaNumerator: 1,
    alphaDenominator: 2,
  });
  assert.equal(good.patternCondition, true);
  assert.equal(good.theoremBiasCondition, true);
  assert.deepEqual(good.uniformMembership, { numerator: '1', denominator: '8' });
  // Directly compute paper's cost formula for all nonmembers as a floating negative check.
  let sum = 0;
  for (let y = 0; y < 16; y++) {
    if (y === 3 || y === 12) continue;
    const dist = (x: number) => [...(x ^ y).toString(2)].filter((v) => v === '1').length;
    sum += 4 + [3, 12].reduce((a, x) => a + (4 - 2 * dist(x)) ** 2 / (4 * dist(x)), 0);
  }
  assert.ok(
    Math.abs(
      Number(good.conditionalNegativeDualCost.numerator) /
        Number(good.conditionalNegativeDualCost.denominator) -
        sum / 14,
    ) < 1e-12,
  );
  const stronger = certifyOracleBlockCode({
    code: ['0011', '1100'],
    ell: 3,
    alphaNumerator: 1,
    alphaDenominator: 2,
  });
  assert.equal(stronger.patternCondition, false);
  assert.equal(stronger.minimumPatternWitness!.matching, 0);
});
test('biased membership remains uniform within a balanced code, and cost is finite', () => {
  const c = certifyOracleBlockCode({
    code: ['0011', '1100'],
    ell: 2,
    alphaNumerator: 1,
    alphaDenominator: 3,
  });
  assert.deepEqual(c.biasedMembership, { numerator: '8', denominator: '81' });
  assert.equal(c.theoremBiasCondition, false);
  assert.ok(Number(c.conditionalNegativeDualCost.numerator) > 0);
});
test('exact decision tree matches independent explicit truth-table pruning for small oracle gates', () => {
  for (const code of [['01'], ['01', '10']])
    for (let blocks = 1; blocks <= 3; blocks++) {
      const n = 2 * blocks,
        all = Array.from({ length: 1 << n }, (_, i) => i);
      const truth = (v: number) =>
        Array.from({ length: blocks }, (_, j) => (v >> (j * 2)) & 3).some((b) =>
          code.includes(b.toString(2).padStart(2, '0')),
        );
      function brute(xs: number[], available: number[], depth: number): number {
        const yes = xs.filter(truth).length;
        let best = Math.max(yes, xs.length - yes);
        if (depth === 0 || best === xs.length) return best;
        for (const i of available) {
          const rest = available.filter((j) => j !== i);
          best = Math.max(
            best,
            brute(
              xs.filter((x) => (x & (1 << i)) === 0),
              rest,
              depth - 1,
            ) +
              brute(
                xs.filter((x) => (x & (1 << i)) !== 0),
                rest,
                depth - 1,
              ),
          );
        }
        return best;
      }
      for (let depth = 0; depth <= Math.min(6, n); depth++)
        assert.equal(
          optimalUniformOracleGateTree({ code, blocks, maxQueries: depth }).correctCompletions,
          brute(
            all,
            Array.from({ length: n }, (_, i) => i),
            depth,
          ),
        );
    }
});
test('rejects unbalanced and duplicate codewords, impossible query domains', () => {
  assert.throws(
    () =>
      certifyOracleBlockCode({ code: ['0000'], ell: 2, alphaNumerator: 1, alphaDenominator: 2 }),
    /balanced/,
  );
  assert.throws(
    () =>
      certifyOracleBlockCode({
        code: ['01', '01'],
        ell: 2,
        alphaNumerator: 1,
        alphaDenominator: 2,
      }),
    /Duplicate/,
  );
  assert.throws(
    () => optimalUniformOracleGateTree({ code: ['01', '10'], blocks: 9, maxQueries: 2 }),
    /domain/,
  );
});

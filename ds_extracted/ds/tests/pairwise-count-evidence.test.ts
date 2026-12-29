import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePairwiseCountEvidence as evaluate } from '../src/core/qpu/pairwise-count-evidence.js';
test('exact Fenwick pair census matches independent quadratic comparisons with ties', () => {
  let state = 321;
  const rnd = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16) % 8;
  for (let k = 0; k < 100; k++) {
    const n = 1 + (k % 47),
      a = Array.from({ length: n }, rnd),
      b = Array.from({ length: n }, rnd);
    let C = 0,
      D = 0,
      ta = 0,
      tb = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const x = a[i]! - a[j]!,
          y = b[i]! - b[j]!;
        if (x === 0) ta++;
        if (y === 0) tb++;
        if (x !== 0 && y !== 0) {
          if (x * y > 0) C++;
          else D++;
        }
      }
    const r = evaluate(a, b);
    assert.deepEqual(r.counts, {
      concordant: String(C),
      discordant: String(D),
      tiesA: String(ta),
      tiesB: String(tb),
      pairs: String((n * (n - 1)) / 2),
    });
    const sa = a.reduce((s, x) => s + x, 0),
      sb = b.reduce((s, x) => s + x, 0);
    if (sa > 0 && sb > 0) {
      const expected = a.reduce((s, x, i) => s + Math.abs(x / sa - b[i]! / sb), 0) / 2;
      assert.ok(Math.abs(r.totalVariation! - expected) < 1e-14);
    }
  }
});
test('large sorted and reversed fixtures retain exact counts without quadratic work', () => {
  const a = Array.from({ length: 20000 }, (_, i) => i + 1);
  const r = evaluate(a, [...a].reverse());
  assert.equal(r.kendallTauB, -1);
  assert.equal(r.counts.discordant, '199990000');
  assert.equal(r.counts.concordant, '0');
  assert.equal(evaluate(a, a).kendallTauB, 1);
});
test('undefined ranks and frequency distributions are explicit and rational TV distinguishes adjacent large counts', () => {
  assert.equal(evaluate([0, 0], [1, 2]).totalVariation, null);
  assert.equal(evaluate([1, 1], [1, 2]).kendallTauB, null);
  const m = Number.MAX_SAFE_INTEGER - 1;
  const r = evaluate([m, 1], [m - 1, 2]);
  assert.equal(r.totalVariation, 1 / Number.MAX_SAFE_INTEGER);
  assert.ok(BigInt(r.totalVariationExact!.numerator) > 0n);
});

test('fused report exposes exact pair evidence for adjacent large observed counts', async () => {
  const { crossBackendConsensus } = await import('../src/core/qpu/cross-backend-consensus.js');
  const m = Math.floor(Number.MAX_SAFE_INTEGER / 2) - 1;
  const problem = {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[1, 1]],
    ineligible: [[false, false]],
    couplings: new Map<number, number>(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  };
  const make = (backend: string, occurrences: number[]) => ({
    backend,
    samples: {
      spins: [
        [-1, 1],
        [1, -1],
      ],
      occurrences,
      energies: [],
      realHardware: false,
      solver: 'fixture',
    },
  });
  const report = crossBackendConsensus(problem, [make('a', [m, 1]), make('b', [m - 1, 2])]);
  assert.equal(report.pairwise[0]!.totalVariation, 1 / (m + 1));
  assert.ok(BigInt(report.pairwise[0]!.totalVariationExact!.numerator) > 0n);
  assert.equal(report.pairwise[0]!.countEvidence?.concordant, '1');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyGraphCutEntanglement } from '../src/research/graph-cut-entanglement.js';
test('deleting one edge from an alternating four-cycle increases pure entanglement despite fewer crossings', () => {
  const g = ['0011', '0011', '1100', '1100'];
  const r = certifyGraphCutEntanglement({ adjacency: g, region: [0, 1], toggleEdge: [0, 2] });
  assert.equal(r.entanglementBits, 1);
  assert.equal(r.maximumMatching.length, 2);
  assert.equal(r.crossingForest, false);
  assert.equal(r.edit!.rankAfter, 2);
  assert.equal(r.edit!.delta, 1);
  assert.equal(r.edit!.case, 'both-outside');
});
test('a crossing forest has matching-equal rank; deleting its indispensable edge reduces one ebit', () => {
  const g = ['01', '10'];
  const r = certifyGraphCutEntanglement({ adjacency: g, region: [0], toggleEdge: [0, 1] });
  assert.equal(r.crossingForest, true);
  assert.equal(r.entanglementBits, r.maximumMatching.length);
  assert.equal(r.edit!.case, 'inside-pairing-one');
  assert.equal(r.edit!.delta, -1);
  const local = certifyGraphCutEntanglement({ adjacency: g, region: [0, 1], toggleEdge: [0, 1] });
  assert.equal(local.edit!.case, 'within-side-local-unitary');
  assert.equal(local.edit!.delta, 0);
});
// Independent exact reduced-density purity of small graph states. Each
// amplitude is a signed integer times 1/sqrt(2^n); trace rho_A^2 is exact.
function purityDenominator(g: string[], left: number[]) {
  const n = g.length,
    right = Array.from({ length: n }, (_, i) => i).filter((i) => !left.includes(i));
  const A = 1 << left.length,
    B = 1 << right.length;
  const signed = Array.from({ length: A }, (_, a) =>
    Array.from({ length: B }, (_, b) => {
      const v: number[] = Array(n).fill(0);
      left.forEach((q, j) => (v[q] = (a >> j) & 1));
      right.forEach((q, j) => (v[q] = (b >> j) & 1));
      let p = 0;
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) if (g[i]![j] === '1') p ^= v[i]! & v[j]!;
      return p === 0 ? 1 : -1;
    }),
  );
  let numerator = 0;
  for (let i = 0; i < A; i++)
    for (let j = 0; j < A; j++) {
      const dot = signed[i]!.reduce((s, v, k) => s + v * signed[j]![k]!, 0);
      numerator += dot * dot;
    }
  return (A * B) ** 2 / numerator;
}
test('80 seeded pure graph states and single edge edits match independent full-state partial traces', () => {
  let seed = 37;
  const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 7) % n;
  for (let t = 0; t < 80; t++) {
    const n = 2 + rand(7),
      g = Array.from({ length: n }, () => Array<number>(n).fill(0));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) g[i]![j] = g[j]![i] = rand(2);
    const l = Array.from({ length: n }, (_, i) => i).filter(() => rand(2) === 1),
      a = rand(n),
      b = (a + 1 + rand(n - 1)) % n;
    const before = g.map((r) => r.join('')),
      r = certifyGraphCutEntanglement({ adjacency: before, region: l, toggleEdge: [a, b] });
    assert.equal(Number(r.purity.denominator), purityDenominator(before, l));
    g[a]![b] = g[a]![b]! ^ 1;
    g[b]![a] = g[b]![a]! ^ 1;
    assert.equal(
      2 ** r.edit!.rankAfter,
      purityDenominator(
        g.map((v) => v.join('')),
        l,
      ),
    );
  }
});
test('malformed graph and cut do not produce entanglement evidence', () => {
  assert.throws(
    () => certifyGraphCutEntanglement({ adjacency: ['01', '00'], region: [0] }),
    /Asymmetric/,
  );
  assert.throws(
    () => certifyGraphCutEntanglement({ adjacency: ['01', '10'], region: [0, 0] }),
    /region/,
  );
  assert.throws(
    () => certifyGraphCutEntanglement({ adjacency: ['01', '10'], region: [0], toggleEdge: [0, 0] }),
    /toggle/,
  );
});
test('balanced rank-optimal versus edge-optimal graph partition can make opposite resource choices', async () => {
  const { optimizeGraphStateCut } = await import('../src/research/graph-cut-entanglement.js');
  const adjacency = ['0011', '0011', '1100', '1100'];
  const out = optimizeGraphStateCut({ adjacency, regionSize: 2, maxCandidates: 100 });
  assert.equal(out.status, 'proven-optimal');
  assert.deepEqual(out.rankBest, { region: [0, 1], rank: 1, edges: 4 });
  assert.deepEqual(out.edgeBest, { region: [0, 2], rank: 2, edges: 2 });
  const limited = optimizeGraphStateCut({ adjacency, regionSize: 2, maxCandidates: 1 });
  assert.equal(limited.status, 'budget-exhausted');
  assert.equal(limited.rankLowerBound, 0);
  const constrained = optimizeGraphStateCut({
    adjacency,
    regionSize: 2,
    required: [0],
    excluded: [1],
    maxCandidates: 100,
  });
  assert.equal(constrained.status, 'proven-optimal');
  assert.equal(constrained.totalCandidates, '2');
  assert.equal(constrained.rankBest!.rank, 2);
});

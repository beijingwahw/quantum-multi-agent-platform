import assert from 'node:assert/strict';
import { test } from 'node:test';
import { precomputeIsingGrayFeatures } from '../src/research/ising-gray-precompute.js';
test('64 seeded sparse/dense signed Ising models match independent full binary-state energy and weighted cut census', () => {
  let seed = 101;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const n = 2 + draw(7),
      linear = Array.from({ length: n }, () => BigInt(draw(21) - 10)),
      linearCutWeights = Array.from({ length: n }, () => BigInt(draw(10))),
      edges: Array<{ left: number; right: number; coefficient: bigint; cutWeight: bigint }> = [];
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        if (draw(3) !== 0)
          edges.push({
            left: i,
            right: j,
            coefficient: BigInt(draw(21) - 10),
            cutWeight: BigInt(draw(10)),
          });
    const result = precomputeIsingGrayFeatures({
      linear,
      linearCutWeights,
      edges,
      maxWork: 100000,
    });
    assert.equal(result.status, 'complete');
    for (let mask = 0; mask < 1 << n; mask++) {
      const sign = (i: number) => (mask & (1 << i) ? -1n : 1n);
      const energy: bigint =
        linear.reduce((s, v, i) => s + v * sign(i), 0n) +
        edges.reduce((s, e) => s + e.coefficient * sign(e.left) * sign(e.right), 0n);
      const cut: bigint =
        linearCutWeights.reduce((s, v, i) => s + (sign(i) < 0n ? v : 0n), 0n) +
        edges.reduce((s, e) => s + (sign(e.left) * sign(e.right) < 0n ? e.cutWeight : 0n), 0n);
      assert.equal(result.energies?.[mask], energy);
      assert.equal(result.cuts?.[mask], cut);
    }
  }
});
test('work preflight and duplicate feature input fail closed', () => {
  const r = {
    linear: [1n, 2n],
    linearCutWeights: [2n, 2n],
    edges: [{ left: 0, right: 1, coefficient: 1n, cutWeight: 3n }],
    maxWork: 100,
  };
  const e = precomputeIsingGrayFeatures(r);
  assert.equal(e.status, 'complete');
  assert.equal(
    precomputeIsingGrayFeatures({ ...r, maxWork: e.requiredWork - 1 }).status,
    'budget-exhausted',
  );
  assert.throws(
    () => precomputeIsingGrayFeatures({ ...r, edges: [...r.edges, ...r.edges] }),
    /Duplicate/,
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCwsGraphDistance,
  verifyCwsLogicalWitness,
  buildDiagonalStitchGraph,
} from '../src/research/cws-graph-distance.js';
import type { CwsGraphCode, DiagonalStitchGate } from '../src/research/cws-graph-distance.js';
const limits = { maxSupports: 100000, maxSearchFieldOps: 50_000_000 };
function brickwall(blocks: number) {
  const n = 3 * blocks,
    gates: DiagonalStitchGate[] = [];
  for (let shift = 0; shift < 4; shift++)
    for (let j = 0; j < blocks; j++) {
      const s = (3 * j + shift) % n;
      gates.push(
        { first: s, second: (s + 1) % n, weight: 1 },
        { first: s, second: (s + 2) % n, weight: 2 },
      );
    }
  const stitched = buildDiagonalStitchGraph(n, 3, gates);
  const generators = [Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 0 : 1))];
  return {
    ...stitched,
    code: { prime: 3, adjacency: stitched.adjacency, classicalGenerators: generators },
  };
}
test('four-layer qutrit brickwall distance 4 for finite 3,4,5,8 block fixtures', () => {
  for (const blocks of [3, 4, 5, 8]) {
    const { code, gateRange, gateRangeUpperBound } = brickwall(blocks);
    const r = certifyCwsGraphDistance(code, { ...limits, stopAfterGlobalExact: true });
    assert.equal(gateRange, 2);
    assert.equal(gateRangeUpperBound, 5);
    assert.equal(r.status, 'proven-exact');
    assert.equal(r.upperBound, 4);
    assert.ok(r.upperBound <= r.localityUpperBound);
    for (const s of [r.graph, r.classical])
      assert.deepEqual(verifyCwsLogicalWitness(code, s.witness.x, s.witness.z), s.witness);
  }
});
function exhaustive(c: CwsGraphCode): { graph: number; classical: number } {
  const q = c.prime,
    n = c.adjacency.length,
    k = c.classicalGenerators.length;
  const vec = (v: number, len: number) =>
    Array.from({ length: len }, () => {
      const a = v % q;
      v = Math.floor(v / q);
      return a;
    });
  let dg = n + 1,
    dc = n + 1;
  for (let a = 0; a < q ** n; a++) {
    const x = vec(a, n),
      gx = c.adjacency.map((row) => row.reduce((s, v, i) => s + v * x[i]!, 0) % q);
    for (let b = 0; b < q ** k; b++) {
      if (
        b === 0 &&
        !c.classicalGenerators.some((row) => row.reduce((s, v, i) => s + v * x[i]!, 0) % q !== 0)
      )
        continue;
      const coeff = vec(b, k),
        z = gx.map(
          (v, j) =>
            (v + c.classicalGenerators.reduce((s, row, i) => s + row[j]! * coeff[i]!, 0)) % q,
        );
      const w = x.reduce((s, v, i) => s + (v || z[i] ? 1 : 0), 0);
      if (b === 0) dg = Math.min(dg, w);
      else dc = Math.min(dc, w);
    }
  }
  return { graph: dg, classical: dc };
}
test('support-space rank solver matches independent exhaustive CWS sectors in 40 seeded prime-field models', () => {
  let seed = 812;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let i = 0; i < 40; i++) {
    const prime = i % 5 === 0 ? 5 : i % 2 === 0 ? 2 : 3,
      n = 2 + draw(prime === 5 ? 2 : 4),
      adjacency = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (let j = 0; j < n; j++)
      for (let k = 0; k < j; k++) {
        adjacency[j]![k] = draw(prime);
        adjacency[k]![j] = adjacency[j]![k]!;
      }
    const g = Array.from({ length: n }, () => draw(prime));
    g[0] = 1;
    const c = { prime, adjacency, classicalGenerators: [g] },
      r = certifyCwsGraphDistance(c, limits),
      reference = exhaustive(c);
    assert.equal(r.graph.exact, true);
    assert.equal(r.classical.exact, true);
    assert.equal(r.graph.upperBound, reference.graph);
    assert.equal(r.classical.upperBound, reference.classical);
  }
});
test('block-independent labels are a negative control: independent logical words imply distance at most two', () => {
  const { code } = brickwall(3),
    n = code.adjacency.length;
  const independent = {
    ...code,
    classicalGenerators: Array.from({ length: 3 }, (_, j) =>
      Array.from({ length: n }, (_, i) => (i === 3 * j + 1 || i === 3 * j + 2 ? 1 : 0)),
    ),
  };
  const r = certifyCwsGraphDistance(independent, limits);
  assert.equal(r.status, 'proven-exact');
  assert.equal(r.upperBound, 2);
});
test('budget exhaustion retains a valid gap, not a distance proof; canceled gates retain declared range', () => {
  const { code } = brickwall(3),
    r = certifyCwsGraphDistance(code, { maxSupports: 0, maxSearchFieldOps: 0 });
  assert.equal(r.status, 'budget-exhausted');
  assert.equal(r.lowerBound, 1);
  assert.ok(r.upperBound >= 4);
  assert.ok(verifyCwsLogicalWitness(code, r.graph.witness.x, r.graph.witness.z));
  const partial = certifyCwsGraphDistance(code, { maxSupports: 1000, maxSearchFieldOps: 1 });
  assert.equal(partial.status, 'budget-exhausted');
  assert.ok(partial.searchFieldOps <= 1);
  const canceled = buildDiagonalStitchGraph(8, 3, [
    { first: 0, second: 3, weight: 1 },
    { first: 0, second: 3, weight: 2 },
  ]);
  assert.equal(canceled.gateRange, 3);
  assert.equal(canceled.adjacency[0]![3], 0);
  assert.equal(canceled.gateRangeUpperBound, 7);
});
test('refuses composite fields, dependent generators, asymmetry and nonlogical stabilizer witnesses', () => {
  const code = {
    prime: 2,
    adjacency: [
      [0, 1],
      [1, 0],
    ],
    classicalGenerators: [[1, 0]],
  };
  assert.equal(verifyCwsLogicalWitness(code, [0, 1], [1, 0]), null);
  assert.throws(() => certifyCwsGraphDistance({ ...code, prime: 4 }, limits), /prime-field/);
  assert.throws(
    () =>
      certifyCwsGraphDistance(
        {
          ...code,
          classicalGenerators: [
            [1, 0],
            [1, 0],
          ],
        },
        limits,
      ),
    /independent/,
  );
  assert.throws(
    () =>
      certifyCwsGraphDistance(
        {
          ...code,
          adjacency: [
            [0, 1],
            [0, 0],
          ],
        },
        limits,
      ),
    /symmetric/,
  );
});

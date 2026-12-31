import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSyndromeCutCost,
  type SyndromeCutRequest,
} from '../src/research/syndrome-cut-cost.js';
const base: SyndromeCutRequest = {
  dataSites: ['a', 'b'],
  physicalSites: ['a', 'b', 'c', 'd'],
  stabilizers: [
    { x: '11', z: '00' },
    { x: '00', z: '11' },
  ],
  couplers: [
    { a: 'a', b: 'b' },
    { a: 'a', b: 'c' },
    { a: 'a', b: 'd' },
  ],
  cuts: [{ id: 'one', side: ['a'], availableSharedBellPairs: 1 }],
  boundaryOperation: 'operator-schmidt-rank-at-most-two',
  targetDepth: 1,
  maxMatchingWork: 100000,
  minimumReferenceFidelity: { numerator: 1, denominator: 2 },
};
test('joint Bell syndrome plus retained state requires two Bell pairs; matching beats edge count', () => {
  const r = evaluateSyndromeCutCost(base),
    c = r.cuts[0]!;
  assert.equal(c.chi, 2);
  assert.equal(c.boundaryEdges, 3);
  assert.equal(c.matchingSize, 1);
  assert.deepEqual(c.minimumVertexCover, ['a']);
  assert.equal(c.exactDepthLower, 2);
  assert.equal(c.approximateDepthLower, 1);
  assert.equal(r.exactTargetRuledOut, true);
  assert.equal(r.referenceFidelityTargetRuledOut, false);
  assert.deepEqual(c.sharedBellPairOnly.halfDiamondMinimum, { numerator: '1', denominator: '2' });
  assert.equal(
    evaluateSyndromeCutCost({ ...base, boundaryOperation: 'arbitrary-two-qubit' }).cuts[0]!
      .exactDepthLower,
    1,
  );
});
test('generator redundancy and basis change do not change row-space digest or cost', () => {
  const r = evaluateSyndromeCutCost(base);
  const q = evaluateSyndromeCutCost({
    ...base,
    stabilizers: [
      { x: '11', z: '11' },
      { x: '11', z: '00' },
      { x: '00', z: '11' },
    ],
  });
  assert.equal(q.modelDigest, r.modelDigest);
  assert.equal(q.cuts[0]!.chi, 2);
  assert.throws(
    () =>
      evaluateSyndromeCutCost({
        ...base,
        stabilizers: [
          { x: '10', z: '00' },
          { x: '00', z: '10' },
        ],
      }),
    /Noncommuting/,
  );
});
test('disconnected cut with positive intrinsic cost forbids exact circuit, not classical readout', () => {
  const r = evaluateSyndromeCutCost({
    ...base,
    couplers: [],
    minimumReferenceFidelity: { numerator: 3, denominator: 4 },
  });
  assert.equal(r.cuts[0]!.exactDepthLower, null);
  assert.equal(r.cuts[0]!.approximateDepthLower, null);
});
test('paper bivariate bicycle [[144,12]] torus half-cut has exact chi=60', () => {
  const nx = 12,
    ny = 6,
    N = nx * ny,
    n = 2 * N;
  const idx = (i: number, j: number) => ((i + nx) % nx) * ny + ((j + ny) % ny);
  const A = [
      [3, 0],
      [0, 1],
      [0, 2],
    ],
    B = [
      [0, 3],
      [1, 0],
      [2, 0],
    ];
  const rows: Array<{ x: string; z: string }> = [];
  for (const kind of ['x', 'z'])
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const bits = new Array<string>(n).fill('0'),
          zero = '0'.repeat(n);
        const [L, R] = kind === 'x' ? [A, B] : [B, A],
          sign = kind === 'x' ? 1 : -1;
        for (const [di, dj] of L) bits[idx(i + sign * di!, j + sign * dj!)] = '1';
        for (const [di, dj] of R) bits[N + idx(i + sign * di!, j + sign * dj!)] = '1';
        rows.push(kind === 'x' ? { x: bits.join(''), z: zero } : { x: zero, z: bits.join('') });
      }
  const sites = Array.from({ length: n }, (_, i) => String(i));
  const r = evaluateSyndromeCutCost({
    ...base,
    dataSites: sites,
    physicalSites: sites,
    stabilizers: rows,
    couplers: [],
    cuts: [
      {
        id: 'half',
        side: sites.filter((_, i) => Math.floor((i % N) / ny) < 6),
        availableSharedBellPairs: 55,
      },
    ],
  });
  assert.equal(r.stabilizerRank, 132);
  assert.equal(r.logicalQubits, 12);
  assert.equal(r.cuts[0]!.rankU, 96);
  assert.equal(r.cuts[0]!.rankOther, 96);
  assert.equal(r.cuts[0]!.chi, 60);
  assert.deepEqual(r.cuts[0]!.sharedBellPairOnly.halfDiamondMinimum, {
    numerator: '31',
    denominator: '32',
  });
});

test('budget exhaustion cannot claim an unverified cut matching and cost', () => {
  assert.throws(
    () =>
      evaluateSyndromeCutCost({
        ...base,
        maxMatchingWork: 1,
        couplers: [
          { a: 'a', b: 'b' },
          { a: 'c', b: 'b' },
        ],
        cuts: [{ id: 'one', side: ['a', 'c'], availableSharedBellPairs: 0 }],
      }),
    /budget exceeded/,
  );
});
test('30 small seeded cuts match independent subset-enumeration rank and maximum matching', () => {
  let state = 260939705;
  const draw = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let trial = 0; trial < 30; trial++) {
    const n = 5,
      sites = Array.from({ length: n }, (_, i) => String(i));
    const rows = Array.from({ length: 5 }, () =>
      Array.from({ length: n }, () => (draw() < 0.5 ? '1' : '0')).join(''),
    );
    const couplers = sites.flatMap((a, i) =>
      sites
        .slice(i + 1)
        .filter(() => draw() < 0.5)
        .map((b) => ({ a, b })),
    );
    const side = sites.slice(0, 1 + (trial % 4)),
      m = {
        ...base,
        dataSites: sites,
        physicalSites: sites,
        stabilizers: rows.map((z) => ({ x: '0'.repeat(n), z })),
        couplers,
        cuts: [{ id: 'cut', side, availableSharedBellPairs: 0 }],
      };
    const set = new Set([0]);
    for (const row of rows) {
      const mask = parseInt(row, 2);
      for (const v of [...set]) set.add(v ^ mask);
    }
    const mask = ((1 << side.length) - 1) << (n - side.length),
      sr = new Set([...set].map((v) => v & mask)),
      sc = new Set([...set].map((v) => v & ~mask));
    const expected = Math.log2(sr.size) + Math.log2(sc.size) - Math.log2(set.size);
    const cross = couplers.filter((e) => side.includes(e.a) !== side.includes(e.b));
    let optimum = 0;
    for (let k = 0; k < 2 ** cross.length; k++) {
      const used = new Set<string>();
      let count = 0,
        valid = true;
      for (const [i, e] of cross.entries())
        if (k & (1 << i)) {
          if (used.has(e.a) || used.has(e.b)) {
            valid = false;
            break;
          }
          used.add(e.a);
          used.add(e.b);
          count++;
        }
      if (valid) optimum = Math.max(optimum, count);
    }
    const c = evaluateSyndromeCutCost(m).cuts[0]!;
    assert.equal(c.chi, expected);
    assert.equal(c.matchingSize, optimum);
    assert.equal(c.minimumVertexCover.length, optimum);
  }
});

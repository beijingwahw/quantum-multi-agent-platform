import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifySignedDephasingCell,
  boundOneBitSignedDephasing,
  replaySignedDephasingCell,
} from '../src/research/signed-dephasing-recovery.js';
const value = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
const matrix = (d: number, q: bigint, edges: ReadonlyArray<readonly [number, number, bigint]>) => {
  const a = Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => (i === j ? q : 0n)),
  );
  for (const [i, j, v] of edges) {
    a[i]![j] = v;
    a[j]![i] = v;
  }
  return a;
};
test('balanced signed forest attains modulus bound with a replayable physical sign correction', () => {
  const a = matrix(4, 4n, [
    [0, 1, -2n],
    [1, 2, 1n],
    [2, 3, -1n],
  ]);
  const c = certifySignedDephasingCell(a);
  assert.equal(c.exact, true);
  assert.deepEqual(c.lower, { numerator: '3', denominator: '8' });
  assert.deepEqual(c.lower, c.upper);
  assert.deepEqual(c.lower, c.modulusUpper);
  assert.equal(c.negativeCycles, 0);
  for (const [i, j] of [
    [0, 1],
    [1, 2],
    [2, 3],
  ])
    assert.equal(
      BigInt(c.correctionSigns[i!]! * c.correctionSigns[j!]!) * a[i!]![j!]!,
      a[i!]![j!]! < 0n ? -a[i!]![j!]! : a[i!]![j!]!,
    );
});
test('frustrated triangle invalidates magnitude-only optimum; exact cycle penalty is rational', () => {
  const a = matrix(4, 3n, [
    [0, 1, -1n],
    [1, 2, -1n],
    [0, 2, -1n],
  ]);
  const c = certifySignedDephasingCell(a);
  assert.equal(c.exact, false);
  assert.deepEqual(c.modulusUpper, { numerator: '3', denominator: '8' });
  assert.deepEqual(c.lower, { numerator: '7', denominator: '24' });
  assert.deepEqual(c.upper, { numerator: '25', denominator: '72' });
  assert.deepEqual(c.disjointCycleProof, [
    { vertices: [0, 1, 2], penalty: { numerator: '1', denominator: '36' } },
  ]);
  // Known feasible complex unitary: three roots of unity and isolated fourth.
  const feasible = 15 / 48;
  assert.ok(value(c.lower) < feasible && feasible < value(c.upper));
});
test('edge-disjoint frustrated triangles add while overlapping cycles never duplicate edge penalties', () => {
  const a = matrix(8, 4n, [
    [0, 1, -1n],
    [1, 2, -1n],
    [0, 2, -1n],
    [3, 4, -1n],
    [4, 5, -1n],
    [3, 5, -1n],
    [1, 6, -1n],
    [0, 6, -1n],
  ]);
  const c = certifySignedDephasingCell(a);
  assert.ok(c.negativeCycles >= 3);
  assert.equal(c.disjointCycleProof.length, 2);
  const used = new Set<string>();
  for (const { vertices } of c.disjointCycleProof)
    for (const [i, u] of vertices.entries()) {
      const v = vertices[(i + 1) % vertices.length]!,
        key = Math.min(u, v) + ':' + Math.max(u, v);
      assert.equal(used.has(key), false);
      used.add(key);
    }
  assert.ok(
    Math.abs(
      value(c.upper) - (value(c.modulusUpper) - 2 * value(c.disjointCycleProof[0]!.penalty)),
    ) < 1e-14,
  );
});
test('one-bit partition exactly preserves qubit dephasing correction sign with all branch mass', () => {
  const branches = [matrix(2, 2n, [[0, 1, 2n]]), matrix(2, 3n, [[0, 1, -3n]]), matrix(2, 1n, [])];
  const r = boundOneBitSignedDephasing(branches);
  assert.equal(r.exact, true);
  assert.deepEqual(r.lower, { numerator: '11', denominator: '12' });
  assert.deepEqual(r.lower, r.fullUpper);
  assert.equal(r.partitions, 4);
  assert.deepEqual(r.partition.flat().sort(), [0, 1, 2]);
});
test('64 independent PSD Gram fixtures: direct sign enumeration and complex feasible phases are contained', () => {
  let rng = 927;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const d = 4,
      q = BigInt(2 + draw(6));
    const signs = Array.from({ length: Number(q) }, () =>
      Array.from({ length: d }, () => (draw(2) === 0 ? 1n : -1n)),
    );
    const a = Array.from({ length: d }, (_, i) =>
      Array.from({ length: d }, (_, j) => signs.reduce((s, row) => s + row[i]! * row[j]!, 0n)),
    );
    const c = certifySignedDephasingCell(a);
    const denom = Number(q) * d * d;
    let best = -Infinity;
    // Independent explicit phase choices, including all sign corrections.
    for (let mask = 0; mask < 4 ** d; mask++) {
      const angles = Array.from({ length: d }, (_, i) => (Math.PI / 2) * ((mask >> (2 * i)) & 3));
      let score = 0;
      for (let i = 0; i < d; i++)
        for (let j = 0; j < d; j++)
          score += Number(a[i]![j]!) * Math.cos(angles[i]! - angles[j]!);
      assert.ok(score / denom <= value(c.upper) + 1e-12);
      if (angles.every((x) => x === 0 || x === Math.PI)) best = Math.max(best, score / denom);
    }
    assert.ok(Math.abs(best - value(c.lower)) < 1e-12);
    assert.ok(value(c.lower) <= value(c.upper));
  }
});
test('malformed or non-PSD input cannot receive a fidelity certificate', () => {
  assert.throws(
    () =>
      certifySignedDephasingCell(
        matrix(4, 1n, [
          [0, 1, -1n],
          [1, 2, -1n],
          [0, 2, -1n],
        ]),
      ),
    /not PSD/,
  );
  assert.throws(
    () =>
      certifySignedDephasingCell([
        [1n, 1n],
        [0n, 1n],
      ]),
    /Asymmetric/,
  );
  assert.throws(() => boundOneBitSignedDephasing([]), /branch count/);
  assert.throws(
    () => boundOneBitSignedDephasing(Array.from({ length: 5 }, () => matrix(8, 1n, []))),
    /branch count/,
  );
});

test('32 independent two-controller sign-pair enumerations reproduce the best one-bit lower bound', () => {
  let rng = 103;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1103515245) + 12345) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let k = 0; k < 32; k++) {
    const d = 4,
      count = 2 + draw(4);
    const branches = Array.from({ length: count }, () => {
      const q = 2 + draw(4);
      const vectors = Array.from({ length: q }, () =>
        Array.from({ length: d }, () => (draw(2) === 0 ? 1n : -1n)),
      );
      return Array.from({ length: d }, (_, i) =>
        Array.from({ length: d }, (_, j) => vectors.reduce((s, row) => s + row[i]! * row[j]!, 0n)),
      );
    });
    const scores = branches.map((a) =>
      Array.from({ length: 1 << d }, (_, mask) => {
        let sum = 0;
        for (let i = 0; i < d; i++)
          for (let j = 0; j < d; j++)
            sum += Number(a[i]![j]!) * (((mask >> i) ^ (mask >> j)) & 1 ? -1 : 1);
        return sum;
      }),
    );
    let best = 0;
    for (let a = 0; a < 1 << d; a++)
      for (let b = 0; b < 1 << d; b++)
        best = Math.max(
          best,
          scores.reduce((sum, s) => sum + Math.max(s[a]!, s[b]!), 0),
        );
    const denom = d * d * branches.reduce((s, a) => s + Number(a[0]![0]!), 0);
    const r = boundOneBitSignedDephasing(branches);
    assert.ok(Math.abs(value(r.lower) - best / denom) < 1e-12);
    assert.ok(value(r.upper) <= value(r.fullUpper) + 1e-12);
  }
});

test('independent replay verifies scores and rejects overlapping, positive, absent or malformed cycles', () => {
  const a = matrix(4, 3n, [
    [0, 1, -1n],
    [1, 2, -1n],
    [0, 2, -1n],
  ]);
  const c = certifySignedDephasingCell(a);
  assert.deepEqual(
    replaySignedDephasingCell(
      a,
      c.correctionSigns,
      c.disjointCycleProof.map((x) => x.vertices),
    ),
    { lower: c.lower, upper: c.upper, exact: c.exact },
  );
  assert.throws(
    () =>
      replaySignedDephasingCell(a, c.correctionSigns, [
        [0, 1, 2],
        [2, 1, 0],
      ]),
    /certificate|repeated/,
  );
  assert.throws(() => replaySignedDephasingCell(a, c.correctionSigns, [[0, 1, 3]]), /Absent/);
  assert.throws(() => replaySignedDephasingCell(a, c.correctionSigns, [[0, 1, 1]]), /Malformed/);
  assert.throws(() => replaySignedDephasingCell(a, [1, 1, 0, 1], []), /correction/);
  const b = matrix(4, 3n, [
    [0, 1, 1n],
    [1, 2, 1n],
    [0, 2, 1n],
  ]);
  assert.throws(() => replaySignedDephasingCell(b, [1, 1, 1, 1], [[0, 1, 2]]), /not frustrated/);
});

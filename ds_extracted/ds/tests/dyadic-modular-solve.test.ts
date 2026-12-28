import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveDyadicModularSystem } from '../src/research/dyadic-modular-solve.js';
test('nonunit pivot is not invertible as a field; divisibility decides feasibility', () => {
  const base = {
    precision: 3,
    matrix: [
      [2, 4],
      [0, 4],
    ],
    columns: 2,
    maxOperations: 10000,
  };
  const yes = solveDyadicModularSystem({ ...base, rhs: [6, 4] });
  assert.equal(yes.status, 'feasible');
  assert.deepEqual(yes.pivots, [2, 4]);
  const no = solveDyadicModularSystem({ ...base, rhs: [1, 4] });
  assert.equal(no.status, 'infeasible');
  assert.equal(no.witness.divisor, 2);
});
test('120 seeded small modular systems agree with independent exhaustive search and replay all certificates', () => {
  let s = 42;
  const rand = (n: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let trial = 0; trial < 120; trial++) {
    const precision = 1 + rand(3),
      m = 1 << precision,
      rows = rand(4),
      columns = rand(4);
    const matrix = Array.from({ length: rows }, () =>
      Array.from({ length: columns }, () => rand(2 * m) - m),
    );
    const rhs = Array.from({ length: rows }, () => rand(m));
    const mod = (v: number) => ((v % m) + m) % m;
    const ok = (x: number[]) =>
      matrix.every((row, i) => mod(row.reduce((sum, a, j) => sum + a * x[j]!, 0)) === rhs[i]);
    let feasible = false;
    for (let i = 0; i < m ** columns; i++) {
      let v = i;
      const x = Array.from({ length: columns }, () => {
        const a = v % m;
        v = Math.floor(v / m);
        return a;
      });
      if (ok(x)) {
        feasible = true;
        break;
      }
    }
    const r = solveDyadicModularSystem({ precision, matrix, rhs, columns, maxOperations: 100000 });
    assert.equal(r.status, feasible ? 'feasible' : 'infeasible');
    if (r.status === 'feasible') assert.ok(ok(r.solution));
    else {
      const w = r.witness;
      for (let j = 0; j < columns; j++)
        assert.equal(
          mod(matrix.reduce((sum, row, i) => sum + w.rowMultipliers[i]! * row[j]!, 0)) % w.divisor,
          0,
        );
      assert.notEqual(
        mod(rhs.reduce((sum, b, i) => sum + w.rowMultipliers[i]! * b, 0)) % w.divisor,
        0,
      );
    }
  }
});
test('work exhaustion withholds conclusions and invalid dimensions fail', () => {
  assert.equal(
    solveDyadicModularSystem({
      precision: 3,
      matrix: [[1]],
      rhs: [1],
      columns: 1,
      maxOperations: 1,
    }).status,
    'budget-exceeded',
  );
  assert.throws(
    () =>
      solveDyadicModularSystem({
        precision: 3,
        matrix: [[1]],
        rhs: [1],
        columns: 2,
        maxOperations: 100,
      }),
    /dimension/,
  );
});
test('exact minimum support matches independent enumeration and budget cannot imply optimality', async () => {
  const { minimizeDyadicSupport } = await import('../src/research/dyadic-modular-solve.js');
  let s = 31;
  const rand = (m: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 8) % m;
  for (let t = 0; t < 36; t++) {
    const m = 4,
      columns = 4,
      rows = 3;
    const matrix = Array.from({ length: rows }, () =>
      Array.from({ length: columns }, () => rand(m)),
    );
    const rhs = Array.from({ length: rows }, () => rand(m));
    let best = Infinity;
    for (let u = 0; u < m ** columns; u++) {
      let v = u;
      const x = Array.from({ length: columns }, () => {
        const a = v % m;
        v = Math.floor(v / m);
        return a;
      });
      if (matrix.every((row, i) => row.reduce((a, b, j) => a + b * x[j]!, 0) % m === rhs[i]))
        best = Math.min(best, x.filter((a) => a !== 0).length);
    }
    const result = minimizeDyadicSupport({
      precision: 2,
      matrix,
      rhs,
      columns,
      maxOperations: 100000,
      maxSubsets: 16,
    });
    if (Number.isFinite(best)) {
      assert.equal(result.status, 'optimal');
      assert.equal(result.minimumSupport, best);
      assert.equal(result.lowerBound, best);
    } else assert.equal(result.status, 'infeasible');
  }
  const bounded = minimizeDyadicSupport({
    precision: 2,
    matrix: [
      [1, 0],
      [0, 1],
    ],
    rhs: [1, 1],
    columns: 2,
    maxOperations: 10000,
    maxSubsets: 1,
  });
  assert.equal(bounded.status, 'budget-exceeded');
  assert.equal(bounded.minimumSupport, null);
  assert.ok(bounded.upperBound !== null);
});

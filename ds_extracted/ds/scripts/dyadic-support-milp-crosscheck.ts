import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { minimizeDyadicSupport } from '../src/research/dyadic-modular-solve.js';
let seed = 271;
const rand = (m: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % m;
const cases = Array.from({ length: 24 }, (_, id) => {
  const precision = 2 + (id % 2),
    M = 1 << precision,
    rows = 2 + (id % 4),
    columns = 4 + (id % 3);
  const matrix = Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () => rand(M) - M / 2),
  );
  const planted = Array.from({ length: columns }, () => rand(M));
  const mod = (x: number) => ((x % M) + M) % M;
  const rhs =
    id % 3 === 0
      ? Array.from({ length: rows }, () => rand(M))
      : matrix.map((row) => mod(row.reduce((sum, a, i) => sum + a * planted[i]!, 0)));
  return { id, precision, matrix, rhs, columns };
});
const py = fileURLToPath(new URL('./dyadic-support-milp-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [py], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  negativeControl: {
    knownPrimalFeasible: boolean;
    knownSupport: number;
    statuses: Array<{ presolve: boolean; solverStatus: number; objective: number | null }>;
  };
  rows: Array<{
    id: number;
    status: 'optimal' | 'infeasible';
    support?: number;
    solution?: number[];
    gap?: number;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
assert.equal(oracle.negativeControl.knownPrimalFeasible, true);
const rows = cases.map((c, i) => {
  const expected = oracle.rows[i]!,
    actual = minimizeDyadicSupport({ ...c, maxOperations: 5_000_000, maxSubsets: 1024 });
  assert.equal(expected.id, c.id);
  assert.equal(actual.status, expected.status);
  if (expected.status === 'optimal') {
    assert.equal(actual.minimumSupport, expected.support);
    assert.equal(expected.gap, 0);
    const M = 1 << c.precision;
    assert.ok(expected.solution!.every((x) => Number.isSafeInteger(x) && x >= 0 && x < M));
    assert.equal(expected.solution!.filter((x) => x !== 0).length, expected.support);
    assert.ok(
      c.matrix.every(
        (row, j) =>
          (((row.reduce((s, a, i) => s + a * expected.solution![i]!, 0) - c.rhs[j]!) % M) + M) %
            M ===
          0,
      ),
    );
  }
  return {
    id: c.id,
    status: actual.status,
    minimumSupport: actual.minimumSupport,
    solverGap: expected.gap ?? null,
    subsetTests: actual.testedSubsets,
  };
});
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      negativeControl: oracle.negativeControl,
      cases: rows.length,
      rows,
    },
    null,
    2,
  ),
);

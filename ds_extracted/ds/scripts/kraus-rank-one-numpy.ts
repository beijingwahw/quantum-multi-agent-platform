import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extractExactKrausRankOne } from '../src/research/exact-kraus-rank-one-extraction.js';
type C = readonly [number, number];
let seed = 12345;
const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
const rn = () => ((next() >>> 16) % 5) - 2;
const random = (): C => [rn(), rn()];
const cases = Array.from({ length: 32 }, (_, i) => {
  const rank = (i % 3) + 1,
    columns = Array.from({ length: rank }, () => Array.from({ length: 3 }, random));
  // Guarantee a nonzero first column; remaining columns may be dependent.
  columns[0]![0] = [1, 0];
  const chi = Array.from({ length: 3 }, (_, a) =>
    Array.from({ length: 3 }, (_, b): C =>
      columns.reduce<C>(
        (sum, col) => {
          const [ar, ai] = col[a]!,
            [br, bi] = col[b]!;
          return [sum[0] + ar * br + ai * bi, sum[1] + ai * br - ar * bi];
        },
        [0, 0],
      ),
    ),
  );
  const d0 = columns[0]!,
    d1 = Array.from({ length: 3 }, random);
  d1[0] = [1, 0];
  const d2 = [...d0];
  return { chi, directions: [d0, d1, d2] };
});
interface Dense {
  coefficients: number[];
  residual: C[][];
}
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./kraus-rank-one-numpy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 30_000 },
);
assert.equal(run.status, 0, run.stderr);
const dense = JSON.parse(run.stdout) as Dense[];
const input = ([re, im]: C) => ({ realNumerator: re, imaginaryNumerator: im, denominator: 1 });
let maxError = 0;
for (const [i, c] of cases.entries()) {
  const actual = extractExactKrausRankOne({
    contextId: 'numpy',
    basis: ['I', 'X', 'Y'],
    maxRationalBits: 512,
    chi: c.chi.map((r) => r.map(input)),
    candidates: c.directions.map((v, j) => ({ id: 'v' + j, vector: v.map(input) })),
  });
  const ref = dense[i]!;
  for (const [j, w] of actual.extracted.entries())
    maxError = Math.max(
      maxError,
      Math.abs(
        Number(w.coefficient.numerator) / Number(w.coefficient.denominator) - ref.coefficients[j]!,
      ),
    );
  for (const [j, row] of actual.residual.entries())
    for (const [k, z] of row.entries()) {
      const expected = ref.residual[j]![k]!;
      maxError = Math.max(
        maxError,
        Math.abs(Number(z.realNumerator) / Number(z.denominator) - expected[0]),
        Math.abs(Number(z.imaginaryNumerator) / Number(z.denominator) - expected[1]),
      );
    }
}
assert.ok(maxError < 1e-8);
console.log(
  JSON.stringify({ cases: cases.length, extractions: cases.length * 3, maxError }, null, 2),
);

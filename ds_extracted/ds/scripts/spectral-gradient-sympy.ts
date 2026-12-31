import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reconstructSpectralGradientKernel } from '../src/research/spectral-gradient-kernel.js';
let seed = 412;
const rnd = () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 7) - 3;
const cases = Array.from({ length: 36 }, (_, id) => {
  const n = 2 + (id % 3),
    coordinates = Array.from({ length: n }, (_, j) => 'x' + j),
    metric = coordinates.map((_, j) => (j + 1) ** 2);
  const nonzero = () => {
    const v = coordinates.map(rnd);
    if (v.every((x) => x === 0)) return [1, ...v.slice(1)];
    return v;
  };
  const probes = Array.from({ length: 1 + ((id * 7) % (n * n + 2)) }, (_, j) => {
    const direction = nonzero(),
      gradient = id % 2 === 0 ? direction.map((x, k) => x * metric[k]!) : nonzero();
    return { id: String(j), direction, gradient };
  });
  return {
    id,
    contextId: 'sympy-' + id,
    coordinates,
    probes,
    maxWork: 2_000_000,
    maxIntegerBits: 1024,
  };
});
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./spectral-gradient-sympy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  sympyVersion: string;
  rows: Array<{ id: number; rank: number; nullity: number; closed: boolean }>;
};
assert.equal(oracle.rows.length, cases.length);
let notClosed = 0;
for (const [i, c] of cases.entries()) {
  const r = reconstructSpectralGradientKernel(c),
    o = oracle.rows[i]!;
  assert.equal(r.status, 'complete');
  assert.equal(c.id, o.id);
  assert.deepEqual([r.rank, r.nullity, r.commutatorClosed], [o.rank, o.nullity, o.closed]);
  if (!o.closed) notClosed++;
}
console.log(
  JSON.stringify(
    { sympyVersion: oracle.sympyVersion, cases: cases.length, verifiedNonLieKernels: notClosed },
    null,
    2,
  ),
);

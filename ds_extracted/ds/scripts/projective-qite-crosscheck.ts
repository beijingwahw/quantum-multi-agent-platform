import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyProjectiveConstrainedQite as f,
  type ProjectiveConstrainedQiteRequest,
} from '../src/research/projective-constrained-qite.js';
let seed = 81213;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
};
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const n = 4;
function hermitian() {
  const rows = Array.from({ length: n }, () => Array.from({ length: n }, () => c(0)));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      const re = draw(7) - 3,
        im = i === j ? 0 : draw(7) - 3;
      rows[i]![j] = c(re, im);
      rows[j]![i] = c(re, -im);
    }
  return rows;
}
function diagonal(values: readonly number[]) {
  return values.map((v, i) => values.map((_, j) => c(i === j ? v : 0)));
}
const cases = Array.from({ length: 64 }, (_, trial) => {
  const state = [9, 12, 12, 16].map((amplitude) => {
    const p = draw(4);
    return c(
      p === 0 ? amplitude : p === 2 ? -amplitude : 0,
      p === 1 ? amplitude : p === 3 ? -amplitude : 0,
      25,
    );
  });
  const constraints = Array.from({ length: trial % 3 }, () =>
    diagonal(Array.from({ length: n }, () => draw(5) - 2)),
  );
  if (trial % 5 === 0 && constraints.length > 0) constraints.push(constraints[0]!);
  const generatorPool = Array.from({ length: 1 + (trial % 6) }, hermitian);
  if (trial % 5 === 0) generatorPool.push(generatorPool[0]!);
  if (trial % 7 === 0) generatorPool.push(diagonal([1, 1, 1, 1]));
  const request: ProjectiveConstrainedQiteRequest = {
    state,
    hamiltonian: hermitian(),
    constraints,
    generatorPool,
    maxIntegerBits: 4096,
  };
  return { request, result: f(request) };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./projective-qite-crosscheck.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error(
    'Independent CQITE least-squares comparison failed: ' + (p.error?.message ?? p.stderr),
  );
console.log(p.stdout.trim());

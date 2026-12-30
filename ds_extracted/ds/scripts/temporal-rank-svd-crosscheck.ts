import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { auditTemporalMemoryRank as f } from '../src/research/temporal-memory-rank.js';
let seed = 312;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
};
const assumptions = {
  twoLevelMemories: false,
  memoryOnlyCommunication: false,
  independentDevices: false,
  fixedCentralMeasurement: false,
  independentRuns: false,
  fixedStrategy: false,
};
const cases = Array.from({ length: 64 }, () => {
  const links = 2 + draw(3),
    A = 1 << links,
    centralOutcomes = 2 + draw(6),
    weights = Array.from({ length: A }, () =>
      Array.from({ length: A * centralOutcomes }, () => 1 + draw(10)),
    );
  const r = { links, centralOutcomes, weights, assumptions, mode: 'exact-distribution' as const };
  return { r, result: f(r) };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./temporal-rank-svd-crosscheck.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error('Independent temporal rank SVD check failed: ' + (p.error?.message ?? p.stderr));
console.log(p.stdout.trim());

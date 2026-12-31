import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { searchBinaryAugustinCapacity as f } from '../src/research/commuting-augustin-capacity.js';
let seed = 7293;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 16) % n;
};
const cases = Array.from({ length: 32 }, () => {
  const first = 1 + draw(98),
    second = 1 + draw(98),
    cost = 1 + draw(4);
  const model = {
    rows: [
      [first, 100 - first],
      [second, 100 - second],
    ],
    costs: [0, cost],
    costCap: { numerator: 1 + draw(4 * cost), denominator: 4 },
    order: (25 + draw(65)) / 100,
    gridDenominator: 128,
  };
  return { model, result: f(model) };
});
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./augustin-commuting-crosscheck.py', import.meta.url))],
  {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
  },
);
if (p.status !== 0 || p.error)
  throw new Error(
    'Independent Augustin scalar optimization failed: ' + (p.error?.message ?? p.stderr),
  );
console.log(p.stdout.trim());

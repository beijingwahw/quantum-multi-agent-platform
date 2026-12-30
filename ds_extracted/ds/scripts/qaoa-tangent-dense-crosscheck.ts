import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateQaoaTangentQfim,
  type QaoaIsingGeometryRequest,
} from '../src/research/qaoa-tangent-qfim.js';
let rng = 191;
const draw = (n: number) => {
  rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
  return (rng >>> 16) % n;
};
const cases = Array.from({ length: 32 }, (): QaoaIsingGeometryRequest => {
  const n = 2 + draw(3);
  return {
    fields: Array.from({ length: n }, () => draw(9) / 4 - 1),
    couplings: Array.from({ length: n - 1 }, (_, i) => ({
      left: i,
      right: i + 1,
      coefficient: draw(9) / 4 - 1,
    })),
    angles: Array.from({ length: 2 + 2 * draw(3) }, () => draw(11) / 10 - 0.5),
    maxWork: 1000000,
  };
});
const result = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./qaoa-tangent-dense-crosscheck.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 30000 },
);
if (result.status !== 0 || result.error)
  throw new Error('Dense QFIM oracle failed: ' + (result.error?.message ?? result.stderr));
const reference = JSON.parse(result.stdout) as {
  scipy: string;
  rows: Array<{ energy: number; gradient: number[]; metric: number[][] }>;
};
if (reference.rows.length !== cases.length) throw new Error('Dense QFIM missing cases');
let maxEnergy = 0,
  maxGradient = 0,
  maxMetric = 0;
for (const [i, input] of cases.entries()) {
  const r = evaluateQaoaTangentQfim(input),
    dense = reference.rows[i]!;
  maxEnergy = Math.max(maxEnergy, Math.abs(r.energy - dense.energy));
  for (const [j, v] of r.gradient.entries()) {
    maxGradient = Math.max(maxGradient, Math.abs(v - dense.gradient[j]!));
    for (const [k, f] of r.metric[j]!.entries())
      maxMetric = Math.max(maxMetric, Math.abs(f - dense.metric[j]![k]!));
  }
}
if (Math.max(maxEnergy, maxGradient, maxMetric) > 1e-9)
  throw new Error('Dense QFIM reference mismatch');
console.log(
  JSON.stringify({
    cases: cases.length,
    scipy: reference.scipy,
    maxEnergy,
    maxGradient,
    maxMetric,
  }),
);

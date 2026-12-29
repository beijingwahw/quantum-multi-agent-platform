import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateBathDephasingVisibility,
  type BathDephasingRequest,
} from '../src/research/bath-dephasing-visibility.js';
let seed = 41205;
const rnd = () => (((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 7) - 3;
const cases: BathDephasingRequest[] = Array.from({ length: 40 }, (_, id) => ({
  contextId: String(id),
  frequencyDenominator: 1 + (id % 5),
  massDenominator: 1 + (id % 7),
  holdPiNumerator: id % 6,
  holdPiDenominator: 1 + (id % 4),
  lines: Array.from({ length: 1 + (id % 4) }, (_, f) => {
    const u = rnd(),
      d = rnd(),
      u2 = rnd(),
      d2 = rnd();
    return {
      frequencyNumerator: f,
      upperMass: u * u + u2 * u2,
      lowerMass: d * d + d2 * d2,
      crossMass: u * d + u2 * d2,
    };
  }),
}));
const input = cases.map((c) => ({
  ...c,
  interval: evaluateBathDephasingVisibility(c).chiInterval,
}));
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./bath-dephasing-mpmath.py', import.meta.url))],
  { encoding: 'utf8', input: JSON.stringify(input), timeout: 60000 },
);
if (p.error || p.status !== 0) throw new Error(p.error?.message ?? p.stderr);
const oracle = JSON.parse(p.stdout) as {
  cases: number;
  mpmathVersion: string;
  maxIntervalWidth: number;
};
assert.equal(oracle.cases, cases.length);
console.log(JSON.stringify(oracle, null, 2));

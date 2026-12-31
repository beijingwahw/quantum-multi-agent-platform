import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyGraphCorrelatedNegativity,
  certifyGraphPauliNegativity,
} from '../src/research/graph-correlated-negativity.js';
let seed = 173;
const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 7) % n;
const cases = Array.from({ length: 36 }, (_, id) => {
  const n = 2 + (id % 5),
    g = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) g[i]![j] = g[j]![i] = rand(2);
  const weights = Array.from({ length: 1 << n }, () => rand(7));
  weights[0]!++;
  const common = {
    id,
    adjacency: g.map((v) => v.join('')),
    region: Array.from({ length: n }, (_, i) => i).filter(() => rand(2) === 1),
    denominator: String(weights.reduce((a, b) => a + b, 0)),
    maxWork: 1_000_000,
  };
  const binary = (mask: number) =>
    Array.from({ length: n }, (_, i) => String((mask >> i) & 1)).join('');
  return id < 24
    ? {
        ...common,
        kind: 'joint-Z' as const,
        categories: weights.map((weight, mask) => ({ weight: String(weight), mask: binary(mask) })),
      }
    : {
        ...common,
        kind: 'joint-Pauli' as const,
        pauliCategories: weights.map((weight, mask) => ({
          weight: String(weight),
          x: binary(mask),
          z: binary(rand(1 << n)),
        })),
      };
});
const py = fileURLToPath(new URL('./graph-correlated-negativity-scipy.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [py], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; traceNorm: number; trace: number }>;
};
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const actual =
      c.kind === 'joint-Z'
        ? certifyGraphCorrelatedNegativity(c)
        : certifyGraphPauliNegativity(c).certificate,
    o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  assert.equal(actual.status, 'certified');
  const norm = Number(actual.traceNorm.numerator) / Number(actual.traceNorm.denominator),
    error = Math.abs(norm - o.traceNorm);
  assert.ok(error < 1e-10);
  assert.ok(Math.abs(o.trace - 1) < 1e-10);
  return {
    id: c.id,
    kind: c.kind,
    qubits: c.adjacency.length,
    traceNorm: norm,
    error,
    ppt: actual.ppt,
  };
});
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: rows.length,
      maxError: Math.max(...rows.map((r) => r.error)),
      rows,
    },
    null,
    2,
  ),
);

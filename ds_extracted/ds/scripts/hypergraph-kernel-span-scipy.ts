import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateHypergraphKernel,
  type HypergraphPhaseEdge,
} from '../src/research/hypergraph-kernel-span.js';
let seed = 261220056;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const cases = Array.from({ length: 36 }, (_, id) => {
  const n = 2 + (id % 5),
    edges: HypergraphPhaseEdge[] = [];
  for (let i = 0; i < n; i++) {
    if (rnd() < 0.25) edges.push({ support: [i], coefficient: 1 });
    for (let j = i + 1; j < n; j++) {
      if (rnd() < 0.4) edges.push({ support: [i, j], coefficient: 1 });
      for (let k = j + 1; k < n; k++)
        if (rnd() < 0.3) edges.push({ support: [i, j, k], coefficient: 2 * rnd() - 1 });
    }
  }
  return {
    id,
    contextId: 'dense-' + id,
    qubits: n,
    edges,
    left: Array.from({ length: n }, rnd),
    right: Array.from({ length: n }, rnd),
    bandwidth: id % 4 === 0 ? 0.0001 : rnd() * 6,
    repetitions: 1 + (id % 6),
    includeLeadingMetric: true,
    maxRank: 10,
    maxWork: 1_000_000,
  };
});
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./hypergraph-kernel-span-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases), encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; fidelity: number; metric: number }>;
};
assert.equal(oracle.rows.length, cases.length);
let maxError = 0,
  maxMetricScaledError = 0,
  compressed = 0;
for (const [i, c] of cases.entries()) {
  const a = evaluateHypergraphKernel(c),
    o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  assert.equal(a.status, 'evaluated');
  maxError = Math.max(maxError, Math.abs(a.fidelity - o.fidelity));
  maxMetricScaledError = Math.max(
    maxMetricScaledError,
    Math.abs(a.leadingMetricQuadratic! - o.metric) / Math.max(1, Math.abs(o.metric)),
  );
  if (a.rank < c.qubits) compressed++;
}
assert.ok(maxError < 1e-10 && maxMetricScaledError < 1e-5);
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: cases.length,
      rankReducedCases: compressed,
      maxError,
      maxMetricScaledError,
    },
    null,
    2,
  ),
);

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  optimizeGraphStateCut,
  certifyGraphCutEntanglement,
} from '../src/research/graph-cut-entanglement.js';
let seed = 78;
const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 7) % n;
const cases = Array.from({ length: 24 }, (_, id) => {
  const n = 4 + (id % 7),
    g = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) g[i]![j] = g[j]![i] = rand(2);
  return {
    id,
    adjacency: g.map((r) => r.join('')),
    regionSize: Math.floor(n / 2),
    required: id % 3 === 0 ? [0] : [],
    excluded: id % 4 === 0 ? [n - 1] : [],
  };
});
const py = fileURLToPath(new URL('./graph-cut-milp-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [py], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{ id: number; region: number[]; edges: number; gap: number }>;
};
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const o = oracle.rows[i]!,
    r = optimizeGraphStateCut({ ...c, maxCandidates: 100000 });
  assert.equal(o.id, c.id);
  assert.equal(o.gap, 0);
  assert.equal(r.status, 'proven-optimal');
  assert.equal(o.region.length, c.regionSize);
  assert.ok(
    c.required.every((x) => o.region.includes(x)) && c.excluded.every((x) => !o.region.includes(x)),
  );
  const check = certifyGraphCutEntanglement({ adjacency: c.adjacency, region: o.region });
  assert.equal(check.crossingEdges, o.edges);
  assert.equal(r.edgeBest!.edges, o.edges);
  return {
    id: c.id,
    edgeOptimum: o.edges,
    edgeOptimumRank: r.edgeBest!.rank,
    rankOptimum: r.rankBest!.rank,
    rankOptimumEdges: r.rankBest!.edges,
    gap: o.gap,
  };
});
console.log(
  JSON.stringify({ scipyVersion: oracle.scipyVersion, cases: rows.length, rows }, null, 2),
);

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { optimizeGraphEdgeBellRouting } from '../src/research/graph-edge-bell-routing.js';
let seed = 91;
const rand = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 7) % n;
const cases = Array.from({ length: 28 }, (_, id) => {
  const m = 3 + (id % 3),
    n = m + 1,
    g = Array.from({ length: n }, () => Array<number>(n).fill(0)),
    placement = Array.from({ length: n }, (_, i) => (i < m ? i : rand(m)));
  let edges = 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      if (edges < 8 && rand(3) === 0) {
        g[i]![j] = g[j]![i] = 1;
        edges++;
      }
  const links = [];
  for (let i = 0; i < m; i++)
    for (let j = i + 1; j < m; j++)
      if (rand(3) !== 0 || (id % 2 === 0 && j === i + 1))
        links.push({
          left: i,
          right: j,
          initialPairs: rand(2),
          pairsPerRound: rand(3),
          startupRounds: rand(3),
        });
  return {
    id,
    adjacency: g.map((v) => v.join('')),
    placement,
    modules: Array.from({ length: m }, (_, i) => String(i)),
    links,
    deadlineRounds: 3,
    maxPathsPerDemand: 4096,
    maxSearchNodes: 1_000_000,
    ...(id < 16
      ? {}
      : {
          linkLoadCaps: links.map(() => rand(5)),
          modulePeakMemoryCaps: Array.from({ length: m }, () => rand(7)),
        }),
  };
});
const script = fileURLToPath(new URL('./graph-bell-routing-milp-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: number;
    status: 'optimal' | 'infeasible';
    rounds?: number;
    pairs?: number;
    gap?: number;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
const rows = cases.map((c, i) => {
  const actual = optimizeGraphEdgeBellRouting(c),
    o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  if (o.status === 'optimal') {
    assert.equal(actual.status, 'proven-edgewise-optimal');
    assert.equal(actual.minimumGenerationRounds, o.rounds);
    assert.equal(o.gap, 0);
    assert.equal(actual.incumbent!.elementaryPairs, o.pairs);
  } else assert.equal(actual.status, 'edgewise-protocol-infeasible');
  return {
    id: c.id,
    status: actual.status,
    cutLower: actual.fundamentalCutLowerBound,
    rounds: actual.minimumGenerationRounds,
    solverGap: o.gap ?? null,
  };
});
console.log(
  JSON.stringify({ scipyVersion: oracle.scipyVersion, cases: rows.length, rows }, null, 2),
);

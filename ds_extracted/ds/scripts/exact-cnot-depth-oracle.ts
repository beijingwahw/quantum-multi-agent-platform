import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  synthesizeExactCnotDepth,
  verifyCnotDepthWitness,
  type CnotArc,
} from '../src/research/exact-cnot-depth.js';
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./exact-cnot-depth-oracle.py', import.meta.url))],
  { encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as Array<{
  graph: string;
  arcs: CnotArc[];
  states: number;
  depthHistogram: Record<string, number>;
  cases: Array<{ rows: number[]; depth: number }>;
}>;
const report = [];
for (const g of oracle) {
  assert.equal(g.states, 20160);
  for (const c of g.cases) {
    const r = {
      contextId: 'truth-table-' + g.graph,
      qubits: 4,
      targetRows: c.rows,
      allowedArcs: g.arcs,
      maxStates: 30000,
      maxLayerApplications: 1_000_000,
    };
    const actual = synthesizeExactCnotDepth(r);
    assert.equal(actual.status, 'optimal');
    assert.equal(actual.depth, c.depth);
    assert.equal(verifyCnotDepthWitness(r, actual.layers!).valid, true);
  }
  report.push({
    graph: g.graph,
    states: g.states,
    histogram: g.depthHistogram,
    verified: g.cases.length,
  });
}
console.log(JSON.stringify(report, null, 2));

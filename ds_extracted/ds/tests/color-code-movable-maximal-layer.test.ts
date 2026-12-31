import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveColorCodeMovableMaximalLayer } from '../src/research/color-code-movable-maximal-layer.js';
const r = {
  edges: [
    ['c1', 'x'],
    ['t1', 'x'],
    ['x', 'a'],
    ['c2', 'x'],
    ['t2', 'x'],
    ['x', 'b'],
  ] as const,
  logicalPlacement: [
    { logicalId: 'C1', vertex: 'c1' },
    { logicalId: 'T1', vertex: 't1' },
    { logicalId: 'C2', vertex: 'c2' },
    { logicalId: 'T2', vertex: 't2' },
  ],
  gates: [
    { id: 'g1', controlId: 'C1', targetId: 'T1' },
    { id: 'g2', controlId: 'C2', targetId: 'T2' },
  ],
  maxUnionEdges: 4,
  maxPathExpansions: 100,
  maxPairTrials: 100,
  maxCandidates: 100,
  maxSelectionNodes: 10000,
  maxReplayNodes: 10000,
};
test('complete maximal movable layer rejects shared two-phase bottleneck and withholds optimality at cap', () => {
  const p = solveColorCodeMovableMaximalLayer(r);
  assert.equal(p.status, 'certified-optimal-movable-color-code-layer');
  assert.equal(p.certificate?.scheduledGateCount, 1);
  assert.equal(p.certificate?.totalTreeEdges, 2);
  const q = solveColorCodeMovableMaximalLayer({ ...r, maxSelectionNodes: 1 });
  assert.equal(q.status, 'certified-movable-color-code-layer-incumbent');
  assert.equal(q.certificate?.completeOptimalityEstablished, false);
});

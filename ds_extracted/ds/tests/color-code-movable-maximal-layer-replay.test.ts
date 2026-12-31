import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveColorCodeMovableMaximalLayer } from '../src/research/color-code-movable-maximal-layer.js';
import { verifyColorCodeMovableMaximalLayer } from '../src/research/color-code-movable-maximal-layer-replay.js';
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
test('independent set-based layer search confirms maximum cardinality and lexicographic tie', () => {
  const p = solveColorCodeMovableMaximalLayer(r),
    v = verifyColorCodeMovableMaximalLayer(r, p);
  assert.equal(v.status, 'verified-optimal-movable-color-code-layer');
  assert.equal(v.certificate?.scheduledGateCount, 1);
  const bad = structuredClone(p);
  bad.certificate!.totalTreeEdges++;
  assert.equal(verifyColorCodeMovableMaximalLayer(r, bad).status, 'proof-mismatch');
  assert.equal(
    verifyColorCodeMovableMaximalLayer({ ...r, maxReplayNodes: 1 }, p).status,
    'movable-color-code-layer-optimum-replay-budget-withheld',
  );
});

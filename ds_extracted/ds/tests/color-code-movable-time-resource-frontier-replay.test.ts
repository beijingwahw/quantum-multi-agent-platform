import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyColorCodeMovableTimeResourceFrontier } from '../src/research/color-code-movable-time-resource-frontier.js';
import { verifyColorCodeMovableTimeResourceFrontier } from '../src/research/color-code-movable-time-resource-frontier-replay.js';
const program = {
  edges: [
    ['c', 'x'],
    ['t', 'x'],
    ['x', 'a'],
    ['a', 'b'],
    ['b', 'v'],
    ['v', 'u'],
  ] as const,
  logicalPlacement: [
    { logicalId: 'C', vertex: 'c' },
    { logicalId: 'T', vertex: 't' },
    { logicalId: 'U', vertex: 'u' },
  ],
  operations: [
    { id: 'g1', controlId: 'C', targetId: 'T' },
    { id: 'g2', controlId: 'T', targetId: 'U' },
  ],
  allowMovement: true,
  maxUnionEdges: 4,
  maxPathExpansions: 100,
  maxPairTrials: 100,
  maxCandidates: 100,
  maxStates: 128,
  maxMenus: 128,
  maxTransitionNodes: 10000,
};
const r = {
  base: { program, phase0Ticks: 3, phase1Ticks: 4, movementCommitTicks: 2, maxTotalTicks: 30 },
  candidatePatchCaps: [4, 5, 6],
  maxMenuOptions: 3,
};
test('pairwise frontier replay rejects fabricated Pareto point or omitted cap', () => {
  const p = certifyColorCodeMovableTimeResourceFrontier(r),
    v = verifyColorCodeMovableTimeResourceFrontier(r, p);
  assert.equal(v.status, 'verified-complete-movable-color-code-resource-time-frontier');
  assert.deepEqual(v.certificate?.frontier, [{ patchCap: 5, minimumDeclaredTicks: 16 }]);
  const bad = structuredClone(p);
  bad.certificate!.frontier.push({ patchCap: 6, minimumDeclaredTicks: 16 });
  assert.equal(verifyColorCodeMovableTimeResourceFrontier(r, bad).status, 'proof-mismatch');
});

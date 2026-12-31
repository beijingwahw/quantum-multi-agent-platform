import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyColorCodeMovableTimeResourceFrontier } from '../src/research/color-code-movable-time-resource-frontier.js';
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
  candidatePatchCaps: [7, 4, 6, 5],
  maxMenuOptions: 4,
};
test('complete exact cap/time frontier identifies minimum five-patch resource for 16 ticks on declared menu', () => {
  const p = certifyColorCodeMovableTimeResourceFrontier(r);
  assert.equal(p.status, 'certified-complete-movable-color-code-resource-time-frontier');
  assert.deepEqual(
    p.certificate?.rows.map((x) => [x.patchCap, x.minimumDeclaredTicks]),
    [
      [4, null],
      [5, 16],
      [6, 16],
      [7, 16],
    ],
  );
  assert.deepEqual(p.certificate?.frontier, [{ patchCap: 5, minimumDeclaredTicks: 16 }]);
  assert.equal(
    certifyColorCodeMovableTimeResourceFrontier({ ...r, maxMenuOptions: 3 }).status,
    'movable-resource-frontier-menu-budget-withheld',
  );
});

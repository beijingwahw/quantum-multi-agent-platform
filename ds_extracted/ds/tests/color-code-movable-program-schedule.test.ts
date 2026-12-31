import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveColorCodeMovableProgramSchedule } from '../src/research/color-code-movable-program-schedule.js';
const r = {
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
test('global movable BFS finds two-layer relocation-enabled program while fixed placement cannot route second gate within cap', () => {
  const p = solveColorCodeMovableProgramSchedule(r);
  assert.equal(p.status, 'certified-optimal-movable-color-code-program');
  assert.equal(p.certificate?.depth, 2);
  assert.equal(p.certificate?.layers[0]?.gates[0]?.moveEndpoint, 'target');
  assert.equal(
    solveColorCodeMovableProgramSchedule({ ...r, allowMovement: false }).status,
    'certified-movable-color-code-program-infeasible-within-route-cap',
  );
  assert.equal(
    solveColorCodeMovableProgramSchedule({ ...r, maxTransitionNodes: 1 }).status,
    'movable-program-search-budget-withheld',
  );
});

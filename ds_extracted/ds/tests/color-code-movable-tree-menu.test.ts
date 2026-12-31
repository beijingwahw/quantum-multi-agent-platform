import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enumerateColorCodeMovableTreeMenu } from '../src/research/color-code-movable-tree-menu.js';
const r = {
  edges: [
    ['c', 'x'],
    ['t', 'x'],
    ['x', 'a'],
    ['a', 'b'],
  ] as const,
  logicalPlacement: [
    { logicalId: 'C', vertex: 'c' },
    { logicalId: 'T', vertex: 't' },
  ],
  gate: { id: 'g', controlId: 'C', targetId: 'T' },
  maxUnionEdges: 4,
  maxPathExpansions: 100,
  maxPairTrials: 100,
  maxCandidates: 100,
};
test('complete movable tree menu includes four static-junction choices and two orientations each for off-path destinations', () => {
  const p = enumerateColorCodeMovableTreeMenu(r);
  assert.equal(p.status, 'certified-complete-movable-color-code-tree-menu');
  assert.equal(p.certificate?.candidateCount, 8);
  assert.equal(p.certificate?.candidates.filter((x) => x.controlPath.at(-1) === 'b').length, 2);
  assert.equal(
    enumerateColorCodeMovableTreeMenu({ ...r, maxCandidates: 7 }).status,
    'movable-tree-menu-budget-withheld',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enumerateColorCodeMovableTreeMenu } from '../src/research/color-code-movable-tree-menu.js';
import { verifyColorCodeMovableTreeMenu } from '../src/research/color-code-movable-tree-menu-replay.js';
const r = {
  edges: [
    ['c', 'x'],
    ['t', 'x'],
    ['x', 'a'],
    ['a', 'b'],
    ['x', 'y'],
    ['y', 'a'],
  ] as const,
  logicalPlacement: [
    { logicalId: 'C', vertex: 'c' },
    { logicalId: 'T', vertex: 't' },
  ],
  gate: { id: 'g', controlId: 'C', targetId: 'T' },
  maxUnionEdges: 5,
  maxPathExpansions: 100,
  maxPairTrials: 100,
  maxCandidates: 100,
};
test('independent breadth-first tree menu includes cyclic topology alternatives but rejects cyclic union paths, omitted candidate', () => {
  const p = enumerateColorCodeMovableTreeMenu(r),
    v = verifyColorCodeMovableTreeMenu(r, p);
  assert.equal(v.status, 'verified-complete-movable-color-code-tree-menu');
  assert.ok(v.certificate.candidateCount > 8);
  const bad = structuredClone(p);
  bad.certificate!.candidates.pop();
  assert.equal(verifyColorCodeMovableTreeMenu(r, bad).status, 'proof-mismatch');
});

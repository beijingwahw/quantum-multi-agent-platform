import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyColorCodeMovableTwoPhaseTree } from '../src/research/color-code-movable-two-phase-tree.js';
import { verifyColorCodeMovableTwoPhaseTree } from '../src/research/color-code-movable-two-phase-tree-replay.js';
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
  gates: [
    {
      id: 'g',
      controlId: 'C',
      targetId: 'T',
      controlPath: ['c', 'x', 'a', 'b'],
      targetPath: ['t', 'x', 'a', 'b'],
      controlPhase: 0 as const,
      moveEndpoint: 'target' as const,
    },
  ],
  maxUnionEdgesPerGate: 4,
};
test('independent tree edge/vertex count and branch occupancy replay rejects forged final placement', () => {
  const p = certifyColorCodeMovableTwoPhaseTree(r),
    v = verifyColorCodeMovableTwoPhaseTree(r, p);
  assert.equal(v.status, 'verified-color-code-movable-two-phase-tree-layer');
  const bad = structuredClone(p);
  bad.certificate!.finalPlacement[1]!.vertex = 't';
  assert.equal(verifyColorCodeMovableTwoPhaseTree(r, bad).status, 'proof-mismatch');
});

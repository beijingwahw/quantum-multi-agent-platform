import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyColorCodeMovableTwoPhaseTree } from '../src/research/color-code-movable-two-phase-tree.js';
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
test('off-path auxiliary tree occupies shared extension both phases and teleports second endpoint', () => {
  const p = certifyColorCodeMovableTwoPhaseTree(r);
  assert.equal(p.status, 'certified-color-code-movable-two-phase-tree-layer');
  assert.deepEqual(p.certificate?.rows[0]?.sharedExtensionVertices, ['x', 'a', 'b']);
  assert.deepEqual(p.certificate?.finalPlacement, [
    { logicalId: 'C', vertex: 'c' },
    { logicalId: 'T', vertex: 'b' },
  ]);
  assert.equal(
    certifyColorCodeMovableTwoPhaseTree({
      ...r,
      gates: [{ ...r.gates[0]!, moveEndpoint: 'control' }],
    }).status,
    'movable-color-code-tree-withheld',
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colorCodeEdgeCapabilities } from '../src/research/color-code-edge-capability.js';
import { certifyColorCodeMovableTwoPhaseTree } from '../src/research/color-code-movable-two-phase-tree.js';
import { verifyColorCodeMovableTwoPhaseTree } from '../src/research/color-code-movable-two-phase-tree-replay.js';
import { enumerateColorCodeMovableTreeMenu } from '../src/research/color-code-movable-tree-menu.js';
import { verifyColorCodeMovableTreeMenu } from '../src/research/color-code-movable-tree-menu-replay.js';
const edges = [
    ['c', 'x'],
    ['t', 'x'],
    ['x', 'a'],
  ] as const,
  edgeCapabilities = [
    { edge: edges[0], supportsZZ: true, supportsXX: false },
    { edge: edges[1], supportsZZ: false, supportsXX: true },
    { edge: edges[2], supportsZZ: true, supportsXX: false },
  ],
  logicalPlacement = [
    { logicalId: 'C', vertex: 'c' },
    { logicalId: 'T', vertex: 't' },
  ],
  gate = { id: 'g', controlId: 'C', targetId: 'T' };
test('explicit parity capabilities permit static junction but exclude off-path suffix without both measurements', () => {
  const m = colorCodeEdgeCapabilities(edges, edgeCapabilities);
  assert.equal(m.supports('x', 'c', 'ZZ'), true);
  assert.equal(m.supports('x', 'a', 'XX'), false);
  const r = {
      edges,
      edgeCapabilities,
      logicalPlacement,
      gate,
      maxUnionEdges: 3,
      maxPathExpansions: 100,
      maxPairTrials: 100,
      maxCandidates: 100,
    },
    p = enumerateColorCodeMovableTreeMenu(r),
    v = verifyColorCodeMovableTreeMenu(r, p);
  assert.equal(v.status, 'verified-complete-movable-color-code-tree-menu');
  assert.equal(p.certificate?.candidateCount, 4);
  assert.ok(p.certificate?.candidates.every((g) => g.controlPath.at(-1) === 'x'));
  const layer = {
    edges,
    edgeCapabilities,
    logicalPlacement,
    gates: [
      {
        ...gate,
        controlPath: ['c', 'x', 'a'],
        targetPath: ['t', 'x', 'a'],
        controlPhase: 0 as const,
        moveEndpoint: 'target' as const,
      },
    ],
    maxUnionEdgesPerGate: 3,
  };
  assert.equal(
    certifyColorCodeMovableTwoPhaseTree(layer).status,
    'movable-color-code-tree-withheld',
  );
  const valid = {
    ...layer,
    gates: [
      {
        ...gate,
        controlPath: ['c', 'x'],
        targetPath: ['t', 'x'],
        controlPhase: 0 as const,
        moveEndpoint: 'none' as const,
      },
    ],
  };
  const proof = certifyColorCodeMovableTwoPhaseTree(valid);
  assert.equal(proof.certificate?.edgeCapabilityModel, 'declared-complete-edge-capabilities');
  assert.equal(
    verifyColorCodeMovableTwoPhaseTree(valid, proof).status,
    'verified-color-code-movable-two-phase-tree-layer',
  );
  assert.throws(() => colorCodeEdgeCapabilities(edges, edgeCapabilities.slice(0, 2)));
});

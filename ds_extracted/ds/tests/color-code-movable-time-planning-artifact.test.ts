import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileColorCodeMovableTimePlanningArtifact } from '../src/core/qpu/color-code-movable-time-planning-artifact.js';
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
test('core weighted movable plan publishes verified minimum 16 declared ticks with no optional final move commit', () => {
  const r = { program, phase0Ticks: 3, phase1Ticks: 4, movementCommitTicks: 2, maxTotalTicks: 20 };
  const p = compileColorCodeMovableTimePlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-movable-color-code-time-planning-artifact');
  assert.equal(p.certificate?.minimumDeclaredTicks, 16);
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.movementCommitTicks),
    [2, 0],
  );
  assert.equal(p.certificate?.minimumPhysicalTimeEstablished, false);
});

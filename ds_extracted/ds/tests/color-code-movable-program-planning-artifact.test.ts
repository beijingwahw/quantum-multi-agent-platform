import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileColorCodeMovableProgramPlanningArtifact } from '../src/core/qpu/color-code-movable-program-planning-artifact.js';
const schedule = {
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
test('core routed program carries placement commits and actual declared patch occupancy, not physical timing', () => {
  const r = { schedule, phase0Ticks: 3, phase1Ticks: 4, movementCommitTicks: 2, maxTotalTicks: 20 };
  const p = compileColorCodeMovableProgramPlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-color-code-movable-program-planning-artifact');
  assert.equal(p.certificate?.minimumRoutedLayers, 2);
  assert.equal(p.certificate?.rows[0]?.commitEnd, 9);
  assert.equal(p.certificate?.minimumTotalTimeEstablished, false);
  assert.equal(
    compileColorCodeMovableProgramPlanningArtifact({ ...r, maxTotalTicks: 13 }).status,
    'color-code-program-core-witness-time-cap-exceeded',
  );
});

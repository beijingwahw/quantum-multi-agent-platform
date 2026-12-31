import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileColorCodeMovableTimePlanningArtifact } from '../src/core/qpu/color-code-movable-time-planning-artifact.js';
import { verifyColorCodeMovableTimePlanningArtifact } from '../src/core/qpu/color-code-movable-time-planning-artifact-replay.js';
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
test('weighted core planning replay independently certifies exact time and rejects omitted patch occupancy', () => {
  const r = { program, phase0Ticks: 3, phase1Ticks: 4, movementCommitTicks: 2, maxTotalTicks: 20 },
    p = compileColorCodeMovableTimePlanningArtifact(r),
    v = verifyColorCodeMovableTimePlanningArtifact(r, p);
  assert.equal(v.status, 'verified-movable-color-code-time-planning-artifact');
  assert.equal(v.certificate?.minimumDeclaredTicks, 16);
  const bad = structuredClone(p);
  bad.certificate!.rows[0]!.phasePatchOccupancy[0] = 0;
  assert.equal(verifyColorCodeMovableTimePlanningArtifact(r, bad).status, 'proof-mismatch');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileColorCodeMovableProgramPlanningArtifact } from '../src/core/qpu/color-code-movable-program-planning-artifact.js';
import { verifyColorCodeMovableProgramPlanningArtifact } from '../src/core/qpu/color-code-movable-program-planning-artifact-replay.js';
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
test('independent core movable scheduling artifact verifies declared phase occupancy and rejects skipped move commit', () => {
  const r = { schedule, phase0Ticks: 3, phase1Ticks: 4, movementCommitTicks: 2, maxTotalTicks: 20 },
    p = compileColorCodeMovableProgramPlanningArtifact(r),
    v = verifyColorCodeMovableProgramPlanningArtifact(r, p);
  assert.equal(v.status, 'verified-color-code-movable-program-planning-artifact');
  const bad = structuredClone(p);
  bad.certificate!.rows[0]!.commitEnd = 7;
  assert.equal(verifyColorCodeMovableProgramPlanningArtifact(r, bad).status, 'proof-mismatch');
});

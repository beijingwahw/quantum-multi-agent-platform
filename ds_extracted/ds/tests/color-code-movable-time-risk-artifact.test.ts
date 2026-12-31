import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileColorCodeMovableTimePlanningArtifact } from '../src/core/qpu/color-code-movable-time-planning-artifact.js';
import { verifyColorCodeMovableTimePlanningArtifact } from '../src/core/qpu/color-code-movable-time-planning-artifact-replay.js';
const edges = [
  ['c', 'x'],
  ['t', 'x'],
  ['c', 'y'],
  ['t', 'y'],
] as const;
const program = {
  edges,
  logicalPlacement: [
    { logicalId: 'C', vertex: 'c' },
    { logicalId: 'T', vertex: 't' },
  ],
  operations: [{ id: 'g', controlId: 'C', targetId: 'T' }],
  allowMovement: true,
  maxUnionEdges: 3,
  maxPathExpansions: 100,
  maxPairTrials: 100,
  maxCandidates: 100,
  maxStates: 128,
  maxMenus: 128,
  maxTransitionNodes: 10000,
};
const edgeBounds = edges.map((edge, i) => ({
  edge,
  xxUpperUnits: i < 2 ? 10 : 1,
  zzUpperUnits: i < 2 ? 10 : 1,
}));
test('core weighted route artifact exposes independently replayed exact union risk ledger per layer and total', () => {
  const r = {
    program,
    phase0Ticks: 3,
    phase1Ticks: 4,
    movementCommitTicks: 2,
    maxTotalTicks: 20,
    riskBudget: { denominator: 100, maxTotalRiskUnits: 2, edgeBounds },
  };
  const p = compileColorCodeMovableTimePlanningArtifact(r),
    v = verifyColorCodeMovableTimePlanningArtifact(r, p);
  assert.equal(v.status, 'verified-movable-color-code-time-planning-artifact');
  assert.equal(v.certificate?.declaredRiskUpperUnits, 2);
  assert.equal(p.certificate?.rows[0]?.riskUpperUnits, 2);
  const bad = structuredClone(p);
  bad.certificate!.declaredRiskUpperUnits = 0;
  assert.equal(verifyColorCodeMovableTimePlanningArtifact(r, bad).status, 'proof-mismatch');
});

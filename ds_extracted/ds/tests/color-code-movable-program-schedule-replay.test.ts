import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveColorCodeMovableProgramSchedule } from '../src/research/color-code-movable-program-schedule.js';
import { verifyColorCodeMovableProgramSchedule } from '../src/research/color-code-movable-program-schedule-replay.js';
const r = {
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
test('independent shorter-frontier exhaustion proves optimal two-layer movement schedule and fixed-placement infeasibility', () => {
  const p = solveColorCodeMovableProgramSchedule(r),
    v = verifyColorCodeMovableProgramSchedule(r, p);
  assert.equal(v.status, 'verified-optimal-movable-color-code-program');
  assert.equal(v.certificate?.minimumDepth, 2);
  const noMove = { ...r, allowMovement: false },
    q = solveColorCodeMovableProgramSchedule(noMove);
  assert.equal(
    verifyColorCodeMovableProgramSchedule(noMove, q).status,
    'verified-movable-color-code-program-infeasible-within-route-cap',
  );
  const bad = structuredClone(p);
  bad.certificate!.depth = 1;
  assert.equal(verifyColorCodeMovableProgramSchedule(r, bad).status, 'proof-mismatch');
});

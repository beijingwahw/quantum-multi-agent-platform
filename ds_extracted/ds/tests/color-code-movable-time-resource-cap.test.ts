import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveColorCodeMovableTimeOptimalProgram } from '../src/research/color-code-movable-time-optimal-program.js';
import { verifyColorCodeMovableTimeOptimalProgram } from '../src/research/color-code-movable-time-optimal-program-replay.js';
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
test('time-optimal movement search enforces resident plus phase patch cap during transitions and replay', () => {
  const r = {
    program,
    phase0Ticks: 3,
    phase1Ticks: 4,
    movementCommitTicks: 2,
    maxTotalTicks: 30,
    maxResidentAndPhasePatches: 5,
  };
  const p = solveColorCodeMovableTimeOptimalProgram(r),
    v = verifyColorCodeMovableTimeOptimalProgram(r, p);
  assert.equal(p.status, 'certified-time-optimal-movable-color-code-program');
  assert.equal(v.status, 'verified-time-optimal-movable-color-code-program');
  assert.equal(p.certificate?.declaredTotalTicks, 16);
  const impossible = { ...r, maxResidentAndPhasePatches: 4 },
    q = solveColorCodeMovableTimeOptimalProgram(impossible);
  assert.equal(
    q.status,
    'certified-movable-color-code-program-infeasible-within-declared-time-cap',
  );
  assert.equal(
    verifyColorCodeMovableTimeOptimalProgram(impossible, q).status,
    'verified-movable-color-code-program-infeasible-within-declared-time-cap',
  );
});

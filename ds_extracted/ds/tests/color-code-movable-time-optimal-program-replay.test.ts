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
test('independent acyclic dynamic program proves no route below 16 declared ticks', () => {
  const r = { program, phase0Ticks: 3, phase1Ticks: 4, movementCommitTicks: 2, maxTotalTicks: 30 },
    p = solveColorCodeMovableTimeOptimalProgram(r),
    v = verifyColorCodeMovableTimeOptimalProgram(r, p);
  assert.equal(v.status, 'verified-time-optimal-movable-color-code-program');
  assert.equal(v.certificate?.minimumDeclaredTicks, 16);
  const impossible = { ...r, maxTotalTicks: 15 },
    q = solveColorCodeMovableTimeOptimalProgram(impossible);
  assert.equal(
    verifyColorCodeMovableTimeOptimalProgram(impossible, q).status,
    'verified-movable-color-code-program-infeasible-within-declared-time-cap',
  );
  const bad = structuredClone(p);
  bad.certificate!.declaredTotalTicks = 15;
  assert.equal(verifyColorCodeMovableTimeOptimalProgram(r, bad).status, 'proof-mismatch');
});

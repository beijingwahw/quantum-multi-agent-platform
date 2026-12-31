import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveColorCodeMovableTimeOptimalProgram } from '../src/research/color-code-movable-time-optimal-program.js';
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
test('time-optimal movable program avoids optional final relocation and proves minimum declared 16 ticks', () => {
  const r = { program, phase0Ticks: 3, phase1Ticks: 4, movementCommitTicks: 2, maxTotalTicks: 30 };
  const p = solveColorCodeMovableTimeOptimalProgram(r);
  assert.equal(p.status, 'certified-time-optimal-movable-color-code-program');
  assert.equal(p.certificate?.declaredTotalTicks, 16);
  assert.equal(p.certificate?.layers[1]?.gates[0]?.moveEndpoint, 'none');
  assert.equal(
    solveColorCodeMovableTimeOptimalProgram({ ...r, maxTotalTicks: 15 }).status,
    'certified-movable-color-code-program-infeasible-within-declared-time-cap',
  );
});

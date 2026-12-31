import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveColorCodeMovableTimeOptimalProgram } from '../src/research/color-code-movable-time-optimal-program.js';
import { verifyColorCodeMovableTimeOptimalProgram } from '../src/research/color-code-movable-time-optimal-program-replay.js';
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
test('union-bound risk-constrained weighted routing retains low risk label and excludes high-risk path', () => {
  const r = {
    program,
    phase0Ticks: 3,
    phase1Ticks: 4,
    movementCommitTicks: 2,
    maxTotalTicks: 20,
    riskBudget: { denominator: 100, maxTotalRiskUnits: 2, edgeBounds },
  };
  const p = solveColorCodeMovableTimeOptimalProgram(r),
    v = verifyColorCodeMovableTimeOptimalProgram(r, p);
  assert.equal(p.status, 'certified-time-optimal-movable-color-code-program');
  assert.equal(v.status, 'verified-time-optimal-movable-color-code-program');
  assert.equal(p.certificate?.declaredRiskUpperUnits, 2);
  assert.equal(p.certificate?.layers[0]?.gates[0]?.controlPath.at(-1), 'y');
  const impossible = { ...r, riskBudget: { ...r.riskBudget, maxTotalRiskUnits: 1 } },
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

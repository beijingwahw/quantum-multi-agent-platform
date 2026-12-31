import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hardQuadraticAssignmentDigest } from '../src/research/hard-quadratic-assignment-bound.js';
import {
  certifyHardAssignmentExternalWitness as certify,
  type HardAssignmentExternalArtifact,
} from '../src/research/hard-assignment-external-evidence.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { exactQpuWelfareModel } from '../src/core/qpu/exact-assignment-welfare.js';
const p: AssignmentProblem = {
  taskIds: ['x', 'y'],
  agentIds: ['a', 'b'],
  weights: [
    [4, 1],
    [1, 4],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 40,
  penaltyCapacity: 40,
};
const artifact = (assignment: number[]): HardAssignmentExternalArtifact => ({
  modelDigest: hardQuadraticAssignmentDigest(p),
  backend: 'milp',
  solver: 'fixture',
  solverVersion: '1',
  status: 'optimal',
  assignment,
  exactObjectiveNumerator: exactQpuWelfareModel(p).score(assignment).toString(),
  solverReportedObjective: assignment[0] === 0 ? 8 : 2,
  wallClockMs: 1,
  timeLimitMs: 10,
});
test('declared optimal status is separated from exact optimum proof and contradiction', () => {
  const a = certify(p, artifact([0, 1]), { maxNodes: 100, maxWork: 10000 });
  assert.equal(a.independentlyProvenOptimal, true);
  const b = certify(p, artifact([1, 0]), { maxNodes: 100, maxWork: 10000 });
  assert.equal(b.independentlyProvenOptimal, false);
  assert.equal(b.declarationContradicted, true);
  const c = certify(p, artifact([0, 1]), { maxNodes: 1, maxWork: 1 });
  assert.equal(c.independentlyProvenOptimal, true); // simple exact root bound already equals witness
});
test('wrong model digest, infeasible assignment and inconsistent numerical score reject', () => {
  assert.throws(
    () => certify(p, { ...artifact([0, 1]), modelDigest: 'bad' }, { maxNodes: 10, maxWork: 1000 }),
    /mismatched/,
  );
  assert.throws(
    () => certify(p, { ...artifact([0, 1]), assignment: [0, 0] }, { maxNodes: 10, maxWork: 1000 }),
    /capacity/,
  );
  assert.throws(
    () =>
      certify(
        p,
        { ...artifact([0, 1]), solverReportedObjective: 7 },
        { maxNodes: 10, maxWork: 1000 },
      ),
    /contradicts/,
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrateAssignmentPriorities } from '../src/research/assignment-lexicographic-calibration.js';
import {
  couplingKey,
  isValidAssignment,
  toAssignmentQubo,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { evaluateAssignmentPenaltyEnvelope } from '../src/research/assignment-penalty-envelope.js';
const options = {
  additiveTolerance: 2,
  maxStates: 65536,
  maxWork: 1_000_000,
  maxWeightedSolves: 128,
};
const fixture: AssignmentProblem = {
  taskIds: ['t0', 't1'],
  agentIds: ['a0', 'a1', 'a2'],
  weights: [
    [7, 3, 100],
    [6, 8, -4],
  ],
  ineligible: [
    [false, false, true],
    [false, false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 0,
  penaltyCapacity: 0,
};
test('actual scheduler QUBO compiler preserves two priority penalties, feasible welfare and strict tolerance', () => {
  const r = calibrateAssignmentPriorities(fixture, options);
  assert.equal(r.status, 'exact-compiled');
  assert.ok(r.calibrated);
  assert.deepEqual(r.assignment, [0, 1]);
  assert.deepEqual(r.exact.lexicographicMinimum, ['0', '0', '-15']);
  assert.equal(fixture.penaltyOneHot, 0);
  assert.equal(fixture.penaltyCapacity, 0);
  const envelope = evaluateAssignmentPenaltyEnvelope(r.calibrated, 65536);
  assert.equal(envelope.primitiveAllGroundStatesHardFeasible, true);
  assert.equal(envelope.compiledAllGroundStatesHardFeasible, true);
  const q = toAssignmentQubo(r.calibrated);
  const energies = Array.from({ length: 64 }, (_, s) => {
    const e =
      q.offset +
      q.linear.reduce((x, v, i) => x + v * ((s >> i) & 1), 0) +
      [...q.quadratic].reduce(
        (x, [key, v]) => x + v * ((s >> Math.floor(key / 6)) & 1) * ((s >> (key % 6)) & 1),
        0,
      );
    return { s, e };
  });
  const min = Math.min(...energies.map((x) => x.e));
  for (const { s, e } of energies)
    if (e - min <= 2) {
      const selection = Array.from({ length: 2 }, (_, t) =>
        Array.from({ length: 3 }, (_, a) => a).filter((a) => s & (1 << (t * 3 + a))),
      );
      assert.ok(selection.every((x) => x.length === 1));
      assert.ok(
        isValidAssignment(
          fixture,
          selection.map((x) => x[0]!),
        ),
      );
    }
});
test('32 independent exhaustive valid assignments verify welfare and compiler replay under heterogeneous integer interactions', () => {
  let seed = 193;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 32; k++) {
    const p = {
      ...fixture,
      weights: Array.from({ length: 2 }, () => Array.from({ length: 3 }, () => draw(21) - 10)),
      ineligible: Array.from({ length: 2 }, (_, t) =>
        Array.from({ length: 3 }, (_, a) => t !== a && draw(4) === 0),
      ),
      couplings: new Map<number, number>(),
    };
    for (let a = 0; a < 6; a++)
      for (let b = a + 1; b < 6; b++)
        if (draw(4) === 0) p.couplings.set(couplingKey(a, b, 6), draw(7) - 3);
    let best = -Infinity;
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++)
        if (isValidAssignment(p, [a, b]))
          best = Math.max(
            best,
            p.weights[0]![a]! +
              p.weights[1]![b]! +
              (p.couplings.get(couplingKey(a, 3 + b, 6)) ?? 0),
          );
    const actual = calibrateAssignmentPriorities(p, options);
    assert.equal(actual.status, 'exact-compiled');
    assert.equal(actual.exact.lexicographicMinimum[2], String(-best));
    assert.ok(
      actual.calibrated &&
        actual.assignment &&
        isValidAssignment(actual.calibrated, actual.assignment),
    );
  }
});
test('hard-infeasible problem returns no deployable assignment; fractional weights are not rounded', () => {
  const p = { ...fixture, agentIds: ['a0'], weights: [[1], [2]], ineligible: [[false], [false]] };
  const r = calibrateAssignmentPriorities(p, options);
  assert.equal(r.status, 'hard-infeasible');
  assert.equal(r.calibrated, null);
  assert.equal(r.assignment, null);
  assert.throws(
    () =>
      calibrateAssignmentPriorities(
        {
          ...fixture,
          weights: [
            [1.25, 3, 4],
            [1, 2, 3],
          ],
        },
        options,
      ),
    /criterion/,
  );
});

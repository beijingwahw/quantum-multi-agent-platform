import test from 'node:test';
import assert from 'node:assert/strict';
import { certifyAssignmentIsingSeparation as certify } from '../src/research/assignment-ising-separation.js';
import {
  toIsing,
  toAssignmentQubo,
  couplingKey,
  decodeCouplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 3]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 3,
  penaltyCapacity: 0,
};
const req = { additiveTolerance: 0.2, maxStates: 16 };
test('actual rounded Ising energy margin and exact hard optimum are independently certified', () => {
  const result = certify(p, req);
  assert.equal(result.status, 'complete');
  assert.equal(result.allNearGroundHardFeasible, true);
  assert.equal(result.allFeasibleGroundStatesHardOptimal, true);
  assert.equal(result.relativeEnergyErrorMaxNumerator, '0');
  assert.equal(result.marginNumerator, (1n << 1074n).toString());
  const tie = certify({ ...p, penaltyOneHot: 2 }, req);
  assert.equal(tie.allNearGroundHardFeasible, false);
  assert.equal(tie.marginNumerator, '0');
});
test('finite invalid-state separation is insufficient if coefficient rounding erases a hard welfare distinction', () => {
  const tiny = { ...p, weights: [[1, 1 + Number.EPSILON]], penaltyOneHot: 10 };
  const result = certify(tiny, req);
  assert.equal(result.status, 'complete');
  assert.equal(result.allNearGroundHardFeasible, true);
  assert.equal(result.allFeasibleGroundStatesHardOptimal, false);
  assert.equal(certify(p, { ...req, maxStates: 1 }).status, 'budget-exhausted');
});

test('32 independent raw-binary exact dyadic censuses verify Ising margin, relative conversion drift and welfare ties', () => {
  let seed = 43197;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 32; k++) {
    const problem: AssignmentProblem = {
      taskIds: ['t0', 't1'],
      agentIds: ['a0', 'a1', 'a2'],
      weights: Array.from({ length: 2 }, () =>
        Array.from({ length: 3 }, () => (random(21) - 10) / 10),
      ),
      ineligible: Array.from({ length: 2 }, (_, i) =>
        Array.from({ length: 3 }, (_, j) => i !== j && random(4) === 0),
      ),
      couplings: new Map([[couplingKey(0, 4, 6), (random(9) - 4) / 10]]),
      penaltyOneHot: random(6) / 2,
      penaltyCapacity: random(6) / 2,
    };
    const ising = toIsing(problem),
      qubo = toAssignmentQubo(problem),
      rows: Array<{ energy: bigint; welfare: bigint | null; relative: bigint }> = [];
    let reference = 0n;
    for (let mask = 0; mask < 64; mask++) {
      const x = Array.from({ length: 6 }, (_, i) => Number(Boolean(mask & (1 << i)))),
        spin = x.map((v) => 1 - 2 * v);
      let ei = exactBinary64Units(ising.offset),
        eq = exactBinary64Units(qubo.offset);
      for (let j = 0; j < 6; j++) {
        ei += exactBinary64Units(ising.h[j]!) * BigInt(spin[j]!);
        eq += exactBinary64Units(qubo.linear[j]!) * BigInt(x[j]!);
      }
      for (const [key, v] of ising.J) {
        const { q1, q2 } = decodeCouplingKey(key, 6);
        ei += exactBinary64Units(v) * BigInt(spin[q1]! * spin[q2]!);
      }
      for (const [key, v] of qubo.quadratic) {
        const { q1, q2 } = decodeCouplingKey(key, 6);
        eq += exactBinary64Units(v) * BigInt(x[q1]! * x[q2]!);
      }
      if (mask === 0) reference = ei - eq;
      const a = x.slice(0, 3).flatMap((v, i) => (v ? [i] : [])),
        b = x.slice(3).flatMap((v, i) => (v ? [i] : []));
      let welfare: bigint | null = null;
      if (
        a.length === 1 &&
        b.length === 1 &&
        a[0] !== b[0] &&
        !problem.ineligible[0]![a[0]!] &&
        !problem.ineligible[1]![b[0]!]
      ) {
        welfare =
          exactBinary64Units(problem.weights[0]![a[0]!]!) +
          exactBinary64Units(problem.weights[1]![b[0]!]!);
        if (a[0] === 0 && b[0] === 1)
          welfare += exactBinary64Units(problem.couplings.get(couplingKey(0, 4, 6))!);
      }
      rows.push({ energy: ei, welfare, relative: ei - eq - reference });
    }
    const feasible = rows.filter((x) => x.welfare !== null),
      invalid = rows.filter((x) => x.welfare === null);
    const low = (xs: typeof rows) => xs.map((v) => v.energy).reduce((x, y) => (x < y ? x : y));
    const best = feasible.map((x) => x.welfare!).reduce((x, y) => (x > y ? x : y)),
      ground = low(feasible);
    const r = certify(problem, { ...req, maxStates: 64 });
    assert.equal(r.status, 'complete');
    assert.equal(r.marginNumerator, (low(invalid) - ground).toString());
    assert.equal(
      r.allFeasibleGroundStatesHardOptimal,
      feasible.filter((x) => x.energy === ground).every((x) => x.welfare === best),
    );
    assert.equal(
      r.relativeEnergyErrorMaxNumerator,
      rows
        .map((x) => (x.relative < 0n ? -x.relative : x.relative))
        .reduce((x, y) => (x > y ? x : y))
        .toString(),
    );
  }
});

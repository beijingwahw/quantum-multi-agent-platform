import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planCenteredQuboWarmStart,
  planCenteredAssignmentWarmStart,
} from '../src/research/centered-qubo.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';

test('centering halves selected-selected cut penalty but does not improve the bound when only residual couplings are cut', () => {
  const q = {
    linear: [0, 0, 0],
    quadratic: [
      { left: 0, right: 1, coefficient: -6 },
      { left: 1, right: 2, coefficient: 4 },
    ],
    offset: 0,
    maxWork: 1000,
  };
  const full = planCenteredQuboWarmStart({ ...q, blocks: [[0], [1], [2]], residualBits: [] });
  assert.equal(full.induced.globalGapUpper.rounded, 10);
  assert.equal(full.centered.globalGapUpper.rounded, 5);
  const residual = planCenteredQuboWarmStart({ ...q, blocks: [[1]], residualBits: [1, 0] });
  assert.equal(residual.induced.globalGapUpper.rounded, 10);
  assert.equal(residual.centered.globalGapUpper.rounded, 10);
  assert.equal(residual.residualBoundaryMass.rounded, 10);
  assert.equal(residual.selectedToSelectedCutMass.rounded, 0);
});
test('signed half-couplings preserve exact dyadic subnormal energy units and reject malformed partitions', () => {
  const r = {
    linear: [0, 0],
    quadratic: [{ left: 0, right: 1, coefficient: -Number.MIN_VALUE }],
    offset: 0,
    blocks: [[0], [1]],
    residualBits: [],
    maxWork: 1000,
  };
  const p = planCenteredQuboWarmStart(r);
  assert.equal(p.centered.globalGapUpper.numerator, '1');
  assert.equal(p.selectedBlocks[0]!.centeredLinear[0]!.numerator, '-1');
  assert.deepEqual(p.centered.bits, [1, 1]);
  assert.throws(() => planCenteredQuboWarmStart({ ...r, blocks: [[0], [0]] }), /overlapping/);
  assert.throws(() => planCenteredQuboWarmStart({ ...r, maxWork: 1 }), /work budget/);
});
test('80 independently enumerated signed small QUBOs verify both full-objective gap and conditional regret', () => {
  let seed = 19;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed % 9) - 4;
  };
  for (let i = 0; i < 80; i++) {
    const n = 5,
      linear = Array.from({ length: n }, rand),
      quadratic = Array.from({ length: n }, (_, a) =>
        Array.from({ length: n - a - 1 }, (_, b) => ({
          left: a,
          right: a + b + 1,
          coefficient: rand(),
        })),
      ).flat();
    const blocks =
        i % 2
          ? [[0, 2], [1, 3], [4]]
          : [
              [0, 2],
              [1, 3],
            ],
      residualBits = i % 2 ? [] : [i % 3 === 0 ? 1 : 0];
    const r = { linear, quadratic, offset: rand(), blocks, residualBits, maxWork: 1000 };
    const p = planCenteredQuboWarmStart(r);
    const energy = (x: readonly number[]) =>
      r.offset +
      linear.reduce((v, h, j) => v + h * x[j]!, 0) +
      quadratic.reduce((v, e) => v + e.coefficient * x[e.left]! * x[e.right]!, 0);
    const optimum = Math.min(
      ...Array.from({ length: 1 << n }, (_, m) => energy(linear.map((_, j) => (m >>> j) & 1))),
    );
    for (const mode of ['induced', 'centered'] as const) {
      const v = p[mode];
      assert.equal(v.energy.rounded, energy(v.bits));
      assert.ok(energy(v.bits) - optimum <= v.globalGapUpper.rounded!);
      for (const [b, block] of blocks.entries()) {
        const local = Math.min(
          ...Array.from({ length: 1 << block.length }, (_, m) => {
            const x = [...v.bits];
            block.forEach((j, k) => (x[j] = (m >>> k) & 1));
            return energy(x);
          }),
        );
        const bound =
          mode === 'induced'
            ? p.selectedBlocks[b]!.inducedConditionalRegretUpper
            : p.selectedBlocks[b]!.centeredConditionalRegretUpper;
        assert.ok(energy(v.bits) - local <= bound.rounded!);
      }
    }
  }
});
test('actual assignment QUBO soft warm starts are independently decoded; no hard feasibility assumption', () => {
  const problem: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[2, 1]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 1,
    penaltyCapacity: 1,
  };
  const p = planCenteredAssignmentWarmStart(problem, [[0], [1]], [], 100);
  assert.equal(p.problemDigest, p.inducedWitness.problemDigest);
  assert.equal(
    BigInt(p.plan.induced.energy.numerator),
    2n * BigInt(p.inducedWitness.exactObjectiveNumerator),
  );
  assert.equal(
    BigInt(p.plan.centered.energy.numerator),
    2n * BigInt(p.centeredWitness.exactObjectiveNumerator),
  );
  assert.equal(p.inducedWitness.hardConstraintFeasible, false);
  assert.equal(p.centeredWitness.hardConstraintFeasible, false);
});
test('tighter structural upper bound is not a guarantee of lower realized warm-start energy', () => {
  const d = planCenteredQuboWarmStart({
    linear: [-2, 0],
    quadratic: [{ left: 0, right: 1, coefficient: 4 }],
    offset: 0,
    blocks: [[0], [1]],
    residualBits: [],
    maxWork: 100,
  });
  assert.equal(d.induced.energy.rounded, -2);
  assert.equal(d.centered.energy.rounded, 0);
  assert.equal(d.induced.globalGapUpper.rounded, 4);
  assert.equal(d.centered.globalGapUpper.rounded, 2);
  assert.equal(d.bestFullObjective, 'induced');
});

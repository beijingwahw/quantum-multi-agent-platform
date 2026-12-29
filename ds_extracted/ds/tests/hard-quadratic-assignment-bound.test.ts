import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveHardQuadraticAssignmentBound as solve } from '../src/research/hard-quadratic-assignment-bound.js';
import {
  couplingKey,
  isValidAssignment,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { exactQpuWelfareModel } from '../src/core/qpu/exact-assignment-welfare.js';
const fixtures = (k: number): AssignmentProblem => {
  const m = 2 + (k % 3),
    n = m + 1,
    N = m * n;
  let seed = 77 + k;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16;
  const couplings = new Map<number, number>();
  for (let t = 0; t < m; t++)
    for (let u = t + 1; u < m; u++)
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++)
          if (a !== b && rnd() % 5 === 0)
            couplings.set(couplingKey(t * n + a, u * n + b, N), ((rnd() % 11) - 5) / 4);
  return {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: Array.from({ length: m }, () =>
      Array.from({ length: n }, () => ((rnd() % 13) - 6) / 4),
    ),
    ineligible: Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => a !== t && rnd() % 4 === 0),
    ),
    couplings,
    penaltyOneHot: 20,
    penaltyCapacity: 20,
  };
};
test('40 exact hard quadratic optima agree with independent complete assignment census', () => {
  for (let k = 0; k < 40; k++) {
    const p = fixtures(k),
      r = solve(p, { maxNodes: 10000, maxWork: 1000000 }),
      expected = exactQpuWelfareModel(p).smallOptimum();
    assert.equal(r.status, 'optimal');
    assert.equal(BigInt(r.objective!.numerator), expected);
    assert.equal(r.absoluteGap!.numerator, '0');
    assert.equal(isValidAssignment(p, r.assignment!), true);
  }
});
test('budget exhaustion preserves feasible incumbent and conservative unresolved upper bound', () => {
  const p = fixtures(2),
    expected = exactQpuWelfareModel(p).smallOptimum()!;
  for (const maxWork of [1, 100, 10000]) {
    const r = solve(p, { maxNodes: 1, maxWork });
    assert.ok(r.upperBound !== null && BigInt(r.upperBound.numerator) >= expected);
    if (r.objective !== null) assert.ok(BigInt(r.objective.numerator) <= expected);
    if (r.status === 'optimal') assert.equal(BigInt(r.objective!.numerator), expected);
  }
});
test('hard capacity infeasibility is distinguished from unproven search', () => {
  const p = fixtures(0);
  p.ineligible = p.ineligible.map(() => [false, true, true]);
  assert.equal(solve(p, { maxNodes: 100, maxWork: 10000 }).status, 'infeasible');
});

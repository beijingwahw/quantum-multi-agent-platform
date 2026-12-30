import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSubspaceModel } from '../src/core/subspace-optimizer.js';
import { searchSubspaceStructuralTargetCost } from '../src/research/subspace-structural-target-cost-search.js';
import {
  selectSubspaceMinimumStructuralQualityCost,
  type SubspaceMinimumStructuralQualityCostRequest,
} from '../src/research/subspace-minimum-structural-quality-cost.js';

test('24 seeded canonical masked assignments compare exact target-directed and complete Pareto search against independent sequence enumeration', () => {
  let rng = 173;
  function next(n: number) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  }
  for (let trial = 0; trial < 24; trial++) {
    const problem = {
      taskIds: ['x', 'y'],
      agentIds: ['a', 'b', 'c'],
      weights: Array.from({ length: 2 }, () => Array.from({ length: 3 }, () => next(19) - 9)),
      ineligible: Array.from({ length: 2 }, (_, i) =>
        Array.from({ length: 3 }, (_, j) => (j === i ? false : next(4) === 0)),
      ),
      couplings: new Map<number, number>(),
      penaltyOneHot: 1,
      penaltyCapacity: 1,
    };
    const topology = trial % 2 === 0 ? ('legacy' as const) : ('move-and-swap' as const);
    const model = buildSubspaceModel(problem, {
      mixerTopology: topology,
      objectivePrecision: 'exact-centered',
      dimensionCap: 32,
    })!;
    assert.ok(model.exactCenteredCost);
    const energy = model.exactCenteredCost.energyUnits,
      min = model.exactCenteredCost.minimumEnergyUnits,
      max = model.exactCenteredCost.maximumEnergyUnits;
    const groups = model.mixers.map((_, group) => ({ group, declaredCost: 1 + next(2) }));
    for (const [numerator, denominator] of [
      [0, 1],
      [1, 2],
      [1, 1],
    ]) {
      let expected: number | undefined;
      function visit(support: ReadonlySet<number>, cost: number, depth: number) {
        let best: bigint | undefined;
        for (const i of support) {
          const u = energy[i]!;
          if (best === undefined || u < best) best = u;
        }
        if (
          best !== undefined &&
          (max - best) * BigInt(denominator!) >= BigInt(numerator!) * (max - min)
        )
          expected = expected === undefined ? cost : Math.min(expected, cost);
        if (depth === 3) return;
        for (const g of groups) {
          if (cost + g.declaredCost > 4) continue;
          const next = new Set(support),
            fiber = model.mixers[g.group]!;
          for (let i = 0; i < fiber.runs.length; i += 2) {
            const members = Array.from(fiber.order.slice(fiber.runs[i], fiber.runs[i + 1]));
            if (members.some((x) => support.has(x))) for (const x of members) next.add(x);
          }
          visit(next, cost + g.declaredCost, depth + 1);
        }
      }
      visit(new Set([0]), 0, 0);
      const r: SubspaceMinimumStructuralQualityCostRequest = {
        problem,
        buildOptions: { mixerTopology: topology },
        dimensionCap: 32,
        initialBasisIndices: [0],
        groupCosts: groups,
        maximumGroupApplications: 3,
        maximumDeclaredCost: 4,
        maxWork: 100000,
        maxStates: 1000,
        maxTransitions: 1000,
        maxDominanceComparisons: 1000,
        minimumNormalizedReachableQuality: {
          numerator: String(numerator),
          denominator: String(denominator),
        },
      };
      const d = searchSubspaceStructuralTargetCost(r),
        whole = selectSubspaceMinimumStructuralQualityCost(r);
      if (expected === undefined) {
        assert.equal(d.status, 'no-target-within-declared-bounds');
        assert.equal(whole.status, 'no-declared-cost-achieves-target');
      } else {
        assert.equal(d.status, 'certified-minimum-target-cost');
        assert.equal(d.certificate?.declaredCost, expected);
        assert.equal(whole.certificate?.selected?.declaredCost, expected);
      }
    }
  }
});

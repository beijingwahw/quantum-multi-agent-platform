import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeProjectiveQpeFilters } from '../src/research/projective-qpe-filter-optimization.js';
import {
  evaluateProjectiveQpeCost,
  type ProjectiveQpeRequest,
} from '../src/research/projective-qpe-cost-ledger.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const input: ProjectiveQpeRequest = {
  contextId: 'finite-qpe',
  modelDigest: 'synthetic',
  assumptions: 'diagonal-commuting-filters-iid-restarts',
  levels: [
    { id: 'target', initialMass: f(1, 10), target: true, qpeTargetReadout: f(1) },
    { id: 'wrong', initialMass: f(9, 10), target: false, qpeTargetReadout: f(0) },
  ],
  preparation: { ticks: 2, physicalQubits: 3 },
  phaseEstimation: { ticks: 100, physicalQubits: 20 },
  filters: [
    {
      id: 'lossy',
      resources: { ticks: 1, physicalQubits: 2 },
      survival: [
        { levelId: 'target', probability: f(1, 2) },
        { levelId: 'wrong', probability: f(0) },
      ],
    },
    {
      id: 'selective',
      resources: { ticks: 4, physicalQubits: 3 },
      survival: [
        { levelId: 'target', probability: f(1) },
        { levelId: 'wrong', probability: f(0) },
      ],
    },
  ],
  maxRationalBits: 256,
};
test('optional subset avoids unnecessary lossy filter and all-mode certifies a different feasible route', () => {
  const r = {
    ledger: input,
    objective: 'ticks' as const,
    selection: 'optional-filters' as const,
    minimumQualifiedProbability: f(1, 10),
    maxWork: 1000,
  };
  const out = optimizeProjectiveQpeFilters(r);
  assert.equal(out.status, 'optimal-for-declared-model');
  assert.deepEqual(out.optimum?.order, ['selective']);
  assert.deepEqual(out.optimum?.replay.projected.expectedTicksPerQualified, f(160));
  assert.equal(
    optimizeProjectiveQpeFilters({ ...r, selection: 'all-filters' }).status,
    'no-qualified-route',
  );
  assert.equal(optimizeProjectiveQpeFilters({ ...r, maxWork: 1 }).status, 'work-budget-exhausted');
  assert.throws(() => optimizeProjectiveQpeFilters({ ...r, minimumQualifiedProbability: f(2) }));
});
test('exact subset DP matches independent exhaustive partial permutations, both objectives and selection modes', () => {
  let seed = 154;
  const rand = (m: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % m;
  };
  for (let trial = 0; trial < 20; trial++) {
    const ledger: ProjectiveQpeRequest = {
      ...input,
      filters: Array.from({ length: 4 }, (_, i) => ({
        id: 'f' + i,
        resources: { ticks: 1 + rand(12), physicalQubits: 1 + rand(20) },
        survival: input.levels.map((l) => ({ levelId: l.id, probability: f(rand(5), 4) })),
      })),
    };
    for (const objective of ['ticks', 'qubit-ticks'] as const)
      for (const selection of ['all-filters', 'optional-filters'] as const) {
        const results: Array<{ numerator: string; denominator: string }> = [];
        const enumerate = (prefix: number[], remaining: number[]) => {
          if (selection === 'optional-filters' || remaining.length === 0) {
            const report = evaluateProjectiveQpeCost({
              ...ledger,
              filters: prefix.map((i) => ledger.filters[i]!),
            });
            const cost =
              objective === 'ticks'
                ? report.projected.expectedTicksPerQualified
                : report.projected.expectedVolumePerQualified;
            if (cost) results.push(cost);
          }
          for (const i of remaining)
            enumerate(
              [...prefix, i],
              remaining.filter((j) => j !== i),
            );
        };
        enumerate([], [0, 1, 2, 3]);
        results.sort((a, b) => {
          const diff =
            BigInt(a.numerator) * BigInt(b.denominator) -
            BigInt(b.numerator) * BigInt(a.denominator);
          return diff < 0n ? -1 : diff > 0n ? 1 : 0;
        });
        const out = optimizeProjectiveQpeFilters({
          ledger,
          objective,
          selection,
          minimumQualifiedProbability: f(0),
          maxWork: 1000,
        });
        if (results.length === 0) {
          assert.equal(out.status, 'no-qualified-route');
          continue;
        }
        assert.equal(out.status, 'optimal-for-declared-model');
        assert.deepEqual(
          objective === 'ticks'
            ? out.optimum?.replay.projected.expectedTicksPerQualified
            : out.optimum?.replay.projected.expectedVolumePerQualified,
          results[0],
        );
      }
  }
});

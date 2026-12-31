import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeProjectiveQpeFilters } from '../src/research/projective-qpe-filter-optimization.js';
import type { ProjectiveQpeRequest } from '../src/research/projective-qpe-cost-ledger.js';
import { verifyProjectiveQpeFilterOptimization } from '../src/research/projective-qpe-filter-optimization-replay.js';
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

test('independent last-filter exact subset recurrence verifies optimal and unavailable routes and work caps', () => {
  const r = {
    ledger: input,
    objective: 'ticks' as const,
    selection: 'optional-filters' as const,
    minimumQualifiedProbability: f(1, 10),
    maxWork: 1000,
  };
  const e = optimizeProjectiveQpeFilters(r);
  assert.equal(verifyProjectiveQpeFilterOptimization(r, e, 1000).valid, true);
  assert.equal(verifyProjectiveQpeFilterOptimization(r, e, 1).status, 'independent-work-exhausted');
  const small = { ...r, maxWork: 1 };
  assert.equal(
    verifyProjectiveQpeFilterOptimization(small, optimizeProjectiveQpeFilters(small), 1000).status,
    'verified-primary-budget-withheld',
  );
  const all = { ...r, selection: 'all-filters' as const };
  assert.equal(
    verifyProjectiveQpeFilterOptimization(all, optimizeProjectiveQpeFilters(all), 1000).valid,
    true,
  );
  assert.equal(
    verifyProjectiveQpeFilterOptimization(r, { ...e, requiredWork: e.requiredWork + 1 }, 1000)
      .valid,
    false,
  );
});
test('24 seeded model populations match independent exact subset and original selected order cost in both objectives', () => {
  for (let k = 0; k < 24; k++) {
    const ledger = {
      ...input,
      filters: Array.from({ length: 4 }, (_, i) => ({
        id: String(i),
        resources: { ticks: 1 + ((k + i * 3) % 11), physicalQubits: 1 + ((k * i) % 17) },
        survival: input.levels.map((l, j) => ({
          levelId: l.id,
          probability: f((k + i + j * 2) % 5, 4),
        })),
      })),
    };
    for (const objective of ['ticks', 'qubit-ticks'] as const)
      for (const selection of ['all-filters', 'optional-filters'] as const) {
        const r = {
          ledger,
          objective,
          selection,
          minimumQualifiedProbability: f(0),
          maxWork: 10000,
        };
        const e = optimizeProjectiveQpeFilters(r),
          v = verifyProjectiveQpeFilterOptimization(r, e, 10000);
        assert.equal(v.valid, true, 'case ' + k + ': ' + (v.error ?? 'unknown'));
      }
  }
});

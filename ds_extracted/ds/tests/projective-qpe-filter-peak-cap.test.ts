import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeProjectiveQpeFilters } from '../src/research/projective-qpe-filter-optimization.js';
import { verifyProjectiveQpeFilterOptimization } from '../src/research/projective-qpe-filter-optimization-replay.js';
import type { ProjectiveQpeRequest } from '../src/research/projective-qpe-cost-ledger.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('exact projective QPE peak-qubit constrained optimum selects qualified alternative rather than rejecting unconstrained winner', () => {
  const ledger: ProjectiveQpeRequest = {
    contextId: 'peak',
    modelDigest: 'declared',
    assumptions: 'diagonal-commuting-filters-iid-restarts',
    levels: [
      { id: 'target', initialMass: f(1, 10), target: true, qpeTargetReadout: f(1) },
      { id: 'wrong', initialMass: f(9, 10), target: false, qpeTargetReadout: f(0) },
    ],
    preparation: { ticks: 2, physicalQubits: 3 },
    phaseEstimation: { ticks: 100, physicalQubits: 20 },
    filters: [
      {
        id: 'high-qubit',
        resources: { ticks: 1, physicalQubits: 25 },
        survival: [
          { levelId: 'target', probability: f(1) },
          { levelId: 'wrong', probability: f(0) },
        ],
      },
      {
        id: 'low-qubit',
        resources: { ticks: 4, physicalQubits: 2 },
        survival: [
          { levelId: 'target', probability: f(1) },
          { levelId: 'wrong', probability: f(1, 10) },
        ],
      },
    ],
    maxRationalBits: 256,
  };
  const r = {
    ledger,
    objective: 'ticks' as const,
    selection: 'optional-filters' as const,
    minimumQualifiedProbability: f(1, 10),
    maxWork: 1000,
  };
  const a = optimizeProjectiveQpeFilters(r);
  assert.deepEqual(a.optimum?.order, ['high-qubit']);
  const q = { ...r, maximumPeakPhysicalQubits: 20 },
    b = optimizeProjectiveQpeFilters(q);
  assert.deepEqual(b.optimum?.order, ['low-qubit']);
  assert.equal(b.optimum?.replay.projected.peakPhysicalQubits, 20);
  assert.equal(verifyProjectiveQpeFilterOptimization(q, b, 1000).valid, true);
  assert.equal(verifyProjectiveQpeFilterOptimization(q, a, 1000).valid, false);
  const denied = { ...q, maximumPeakPhysicalQubits: 19 };
  const e = optimizeProjectiveQpeFilters(denied);
  assert.equal(e.status, 'no-qualified-route');
  assert.equal(verifyProjectiveQpeFilterOptimization(denied, e, 1000).valid, true);
});

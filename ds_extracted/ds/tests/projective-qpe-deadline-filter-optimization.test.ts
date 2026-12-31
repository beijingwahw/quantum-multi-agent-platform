import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeProjectiveQpeDeadlineFilters } from '../src/research/projective-qpe-deadline-filter-optimization.js';
import { verifyProjectiveQpeDeadlineFilterOptimization } from '../src/research/projective-qpe-deadline-filter-optimization-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('deadline optimizer puts cheap rejection first if all filters required and omits redundant filter if optional', () => {
  const deadline = {
    ledger: {
      contextId: 'deadline-opt',
      modelDigest: 'declared',
      assumptions: 'diagonal-commuting-filters-iid-restarts' as const,
      levels: [
        { id: 'target', initialMass: f(1, 2), target: true, qpeTargetReadout: f(1) },
        { id: 'other', initialMass: f(1, 2), target: false, qpeTargetReadout: f(0) },
      ],
      preparation: { ticks: 1, physicalQubits: 2 },
      phaseEstimation: { ticks: 3, physicalQubits: 4 },
      filters: [
        {
          id: 'expensive',
          resources: { ticks: 3, physicalQubits: 2 },
          survival: [
            { levelId: 'target', probability: f(1) },
            { levelId: 'other', probability: f(1) },
          ],
        },
        {
          id: 'cheap',
          resources: { ticks: 1, physicalQubits: 2 },
          survival: [
            { levelId: 'target', probability: f(1) },
            { levelId: 'other', probability: f(0) },
          ],
        },
      ],
      maxRationalBits: 128,
    },
    deadlineTicks: 10,
    maximumAttempts: 4,
    maximumWork: 1000,
    minimumJointSuccess: f(3, 4),
  };
  const r = {
    deadline,
    selection: 'all-filters' as const,
    maximumPlans: 10,
    maximumAggregateWork: 10000,
  };
  const p = optimizeProjectiveQpeDeadlineFilters(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.selectedFilterIds, ['cheap', 'expensive']);
  assert.deepEqual(p.certificate.maximumJointSuccess, f(3, 4));
  assert.equal(
    verifyProjectiveQpeDeadlineFilterOptimization(r, p).status,
    'verified-optimal-projective-QPE-deadline-filter-plan',
  );
  const optional = { ...r, selection: 'optional-filters' as const };
  const q = optimizeProjectiveQpeDeadlineFilters(optional);
  assert.ok(q.certificate);
  assert.deepEqual(q.certificate.selectedFilterIds, ['cheap']);
  assert.deepEqual(q.certificate.maximumJointSuccess, f(7, 8));
  assert.equal(
    verifyProjectiveQpeDeadlineFilterOptimization(optional, q).status,
    'verified-optimal-projective-QPE-deadline-filter-plan',
  );
  assert.equal(
    verifyProjectiveQpeDeadlineFilterOptimization(r, {
      ...p,
      certificate: { ...p.certificate, selectedOrder: [0, 1] },
    }).status,
    'proof-mismatch',
  );
});

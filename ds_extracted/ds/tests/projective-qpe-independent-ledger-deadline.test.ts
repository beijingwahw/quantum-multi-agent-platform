import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectiveQpeDeadlineRestarts } from '../src/research/projective-qpe-deadline-restarts.js';
import { verifyProjectiveQpeDeadlineRestarts } from '../src/research/projective-qpe-deadline-restarts-replay.js';
import { optimizeProjectiveQpeDeadlineFilters } from '../src/research/projective-qpe-deadline-filter-optimization.js';
import { verifyProjectiveQpeDeadlineFilterOptimization } from '../src/research/projective-qpe-deadline-filter-optimization-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('actual finite deadline and ordered menu replay reject tampering with nested original projective QPE resource ledger', () => {
  const r = {
    ledger: {
      contextId: 'deadline-test',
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
          id: 'filter',
          resources: { ticks: 1, physicalQubits: 2 },
          survival: [
            { levelId: 'target', probability: f(1) },
            { levelId: 'other', probability: f(0) },
          ],
        },
      ],
      maxRationalBits: 128,
    },
    deadlineTicks: 7,
    maximumAttempts: 3,
    maximumWork: 1000,
    minimumJointSuccess: f(3, 4),
  };

  const p = certifyProjectiveQpeDeadlineRestarts(r);
  assert.ok(p.certificate);
  const modified = structuredClone(p);
  modified.certificate.ledger.projected.peakPhysicalQubits++;
  assert.equal(verifyProjectiveQpeDeadlineRestarts(r, modified).status, 'proof-mismatch');
  const menu = {
    deadline: r,
    selection: 'optional-filters' as const,
    maximumPlans: 10,
    maximumAggregateWork: 10000,
  };
  const e = optimizeProjectiveQpeDeadlineFilters(menu);
  assert.ok(e.certificate);
  const corrupted = structuredClone(e);
  corrupted.certificate.original.projected.peakPhysicalQubits++;
  assert.equal(
    verifyProjectiveQpeDeadlineFilterOptimization(menu, corrupted).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyProjectiveQpeDeadlineFilterOptimization(menu, e).status,
    'verified-optimal-projective-QPE-deadline-filter-plan',
  );
});

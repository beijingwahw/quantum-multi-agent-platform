import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProjectiveQpeRequest } from '../src/research/projective-qpe-cost-ledger.js';
import { compileProjectiveQpeFilterPlanningArtifact } from '../src/core/qpu/projective-qpe-filter-planning-artifact.js';
import { verifyProjectiveQpeFilterPlanningArtifact } from '../src/core/qpu/projective-qpe-filter-planning-artifact-replay.js';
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

test('independently verified qualified projective QPE filter resource artifact admits only exact expected resource cap', () => {
  const optimization = {
    ledger: input,
    objective: 'ticks' as const,
    selection: 'optional-filters' as const,
    minimumQualifiedProbability: f(1, 10),
    maxWork: 1000,
    maximumPeakPhysicalQubits: 20,
  };
  const r = { optimization, maxIndependentWork: 1000, maximumExpectedResourcePerQualified: f(160) };
  const e = compileProjectiveQpeFilterPlanningArtifact(r);
  assert.deepEqual(e.certificate?.selectedOrder, ['selective']);
  assert.equal(verifyProjectiveQpeFilterPlanningArtifact(r, e).certificate?.admitted, true);
  const denied = { ...r, maximumExpectedResourcePerQualified: f(159) },
    d = compileProjectiveQpeFilterPlanningArtifact(denied);
  assert.equal(d.certificate?.selectedOrder, null);
  assert.equal(verifyProjectiveQpeFilterPlanningArtifact(denied, d).certificate?.admitted, false);
  assert.equal(verifyProjectiveQpeFilterPlanningArtifact(denied, e).status, 'proof-mismatch');
  assert.equal(
    compileProjectiveQpeFilterPlanningArtifact({ ...r, maxIndependentWork: 1 }).certificate,
    null,
  );
});

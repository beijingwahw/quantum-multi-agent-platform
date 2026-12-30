import assert from 'node:assert/strict';
import { test } from 'node:test';
import { couplingKey } from '../src/core/quantum-optimizer.js';
import { type CoupledColoredAssignmentQuotaRequest } from '../src/research/coupled-colored-assignment-quota.js';
import {
  auditCoupledQuotaShots,
  certifyCoupledQuotaShotTarget,
  type CoupledQuotaShotArtifact,
} from '../src/research/coupled-quota-shot-audit.js';
const request: CoupledColoredAssignmentQuotaRequest = {
  problem: {
    taskIds: ['t0', 't1'],
    agentIds: ['a0', 'a1', 'a2'],
    weights: [
      [10, 0, 0],
      [0, 0, 2],
    ],
    ineligible: [
      [false, false, false],
      [false, false, false],
    ],
    couplings: new Map([[couplingKey(1, 5, 6), 50]]),
    penaltyOneHot: 100,
    penaltyCapacity: 100,
  },
  quotas: [{ color: 'reserve', minimumUnits: 1 }],
  labels: [
    [null, { color: 'reserve', units: 1 }, null],
    [null, null, { color: 'reserve', units: 1 }],
  ],
  objective: 'strict-quotas',
  maxNodes: 1000,
  maxWork: 10000,
};
test('unrepaired raw shots separate hard, strict quota, and exact coupled optimum success', () => {
  const { targetDigest } = certifyCoupledQuotaShotTarget(request);
  const artifact: CoupledQuotaShotArtifact = {
    targetDigest,
    executionId: 'synthetic-fixture',
    evidenceOrigin: 'synthetic',
    outcomes: [
      { bits: '010001', count: 2 }, // exact optimal
      { bits: '100001', count: 3 }, // feasible quota but suboptimal
      { bits: '100010', count: 5 }, // hard feasible only
      { bits: '100100', count: 7 }, // reused agent
      { bits: '110001', count: 11 }, // multi hot
    ],
  };
  const e = auditCoupledQuotaShots(request, artifact);
  assert.equal(e.shots, 28);
  assert.equal(e.hardFeasibleShots, 10);
  assert.equal(e.strictQuotaShots, 5);
  assert.equal(e.minimumDeficitShots, 5);
  assert.equal(e.exactOptimalShots, 2);
  assert.equal(e.empiricalExactOptimalFraction, 2 / 28);
  assert.equal(e.quantumAdvantageClaimAllowed, false);
  assert.throws(
    () =>
      auditCoupledQuotaShots(
        { ...request, quotas: [{ color: 'reserve', minimumUnits: 2 }] },
        artifact,
      ),
    /unproved/,
  );
  assert.throws(() => auditCoupledQuotaShots({ ...request, maxNodes: 1 }, artifact), /unproved/);
  assert.throws(
    () =>
      auditCoupledQuotaShots(request, {
        ...artifact,
        outcomes: [...artifact.outcomes, artifact.outcomes[0]!],
      }),
    /duplicate/,
  );
});

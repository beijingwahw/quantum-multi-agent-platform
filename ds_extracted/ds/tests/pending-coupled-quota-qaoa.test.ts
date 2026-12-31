import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QuantumScheduler,
  type PendingCoupledQuotaQaoaRequest,
} from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
test('actual scheduler budgeted strict quota QAOA preserves pending state and distinguishes stale live graph from historical evidence', async () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    for (const id of ['a', 'b']) s.registerAgent(makeAgent(id, ['common']));
    const t = s.submitTask(makeTask('reserve', 'common'));
    const r: PendingCoupledQuotaQaoaRequest = {
      taskIds: [t.id],
      quotas: [{ color: 'reserve', minimumUnits: 1 }],
      objective: 'strict-quotas',
      maxNodes: 100,
      maxWork: 1000,
      offers: [
        { taskId: t.id, agentId: 'a', welfare: 5, color: null, quotaUnits: 0 },
        { taskId: t.id, agentId: 'b', welfare: 1, color: 'reserve', quotaUnits: 2 },
      ],
      couplings: [],
      maxVariables: 16,
      maxCompileWork: 10000,
      layers: 1,
      maxTotalSimulatorWork: 100000,
      optimizer: {
        method: 'adam-spsa',
        initial: [0.3, 0.6],
        bounds: [
          { min: -3, max: 3 },
          { min: -3, max: 3 },
        ],
        maxEvaluations: 6,
        maxShots: 192,
        shotsPerEvaluation: 32,
        validationPairs: 1,
        seed: 42,
        learningRate: 0.03,
        probeRadius: 0.1,
      },
    };
    const good = await s.inspectPendingCoupledQuotaQaoa(r);
    assert.equal(good.report.status, 'complete');
    assert.equal(good.report.finalEvidence?.shots, 32);
    assert.equal(good.currentHardGraphMatchesSnapshot, true);
    assert.equal(t.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
    const pending = s.inspectPendingCoupledQuotaQaoa(r);
    s.unregisterAgent('b');
    const changed = await pending;
    assert.equal(changed.report.status, 'complete');
    assert.equal(changed.hardSnapshotDigest, good.hardSnapshotDigest);
    assert.equal(changed.currentHardGraphMatchesSnapshot, false);
    assert.equal(t.status, 'pending');
    assert.deepEqual(s.checkInvariants(), []);
  } finally {
    s.shutdown();
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('current highest ready task binds exact aligned Fisher target and Bell/time menu without hardware claim', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('metrology-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('metrology-low', 'quantum', 'low')),
      input = {
        model: {
          probe: {
            bellWeight: f(1, 3),
            amplitudeSurvival: f(1),
            dephasingFactor: f(1),
            maximumRationalBits: 256,
          },
          localShotTicks: 1,
          jointShotTicks: 1,
          jointShotBellPairs: 1,
          maximumLocalShots: 4,
          maximumJointShots: 4,
          maximumTotalTicks: 4,
          maximumBellPairs: 2,
          maximumJointCandidates: 8,
        },
        minimumDeclaredFisher: { numerator: '1', denominator: '2' },
      };
    assert.throws(
      () => scheduler.inspectPendingExactHybridMetrologyReadoutPlan(low.id, input),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingExactHybridMetrologyReadoutPlan(high.id, input);
    assert.equal(p.admittedOnDeclaredModel, true);
    assert.equal(p.selected?.jointShots, 2);
    assert.deepEqual(p.selected?.totalFisher, { numerator: '5', denominator: '9' });
    assert.equal(
      scheduler.revalidatePendingExactHybridMetrologyReadoutPlan(high.id, input, p).certificate
        ?.hardwareExecuted,
      false,
    );
    const onlyLocal = { ...input, model: { ...input.model, maximumBellPairs: 0 } };
    assert.equal(
      scheduler.inspectPendingExactHybridMetrologyReadoutPlan(high.id, onlyLocal)
        .admittedOnDeclaredModel,
      false,
    );
    assert.equal(
      scheduler.revalidatePendingExactHybridMetrologyReadoutPlan(high.id, onlyLocal, p).certificate,
      null,
    );
    scheduler.submitTask(makeTask('metrology-new', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingExactHybridMetrologyReadoutPlan(high.id, input, p).certificate,
      null,
    );
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

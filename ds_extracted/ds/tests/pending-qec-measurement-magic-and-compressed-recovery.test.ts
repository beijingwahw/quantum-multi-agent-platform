import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const model = {
  physicalQubits: 25,
  logicalQubits: 1,
  distance: 5,
  maximumMeasurements: 2,
  maximumNativeMagicGates: 1,
  measurementCost: 1,
  magicCost: 2,
  maximumIntegerBits: 512,
  maximumMenuRows: 100,
};
test('actual highest-ready QEC resource envelope can exclude insufficient model without pretending sufficient recovery', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('qec-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('qec-low', 'quantum', 'low'));
    assert.throws(
      () => scheduler.inspectPendingQecMeasurementMagicResourceEnvelope(low.id, model),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingQecMeasurementMagicResourceEnvelope(high.id, model);
    assert.equal(p.notExcludedByNecessaryBounds, false);
    const r = scheduler.revalidatePendingQecMeasurementMagicResourceEnvelope(high.id, model, p);
    assert.equal(r.certificate?.excludedByNecessaryBounds, true);
    assert.equal(r.certificate?.sufficientRecoveryEstablished, false);
    scheduler.submitTask(makeTask('qec-new', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingQecMeasurementMagicResourceEnvelope(high.id, model, p).certificate,
      null,
    );
  } finally {
    scheduler.shutdown();
  }
});
test('highest-ready Shor task binds six exact declared linear parity readouts and rejects five-cap counterexample', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('shor-high', 'quantum', 'critical')),
      input = {
        model: {
          stabilizerGenerators: [
            'ZZIIIIIII',
            'IZZIIIIII',
            'IIIZZIIII',
            'IIIIZZIII',
            'IIIIIIZZI',
            'IIIIIIIZZ',
            'XXXXXXIII',
            'IIIXXXXXX',
          ],
          logicalX: ['ZIIZIIZII'],
          logicalZ: ['XXXIIIIII'],
          correctionRadius: 1,
          maximumEnumeratedErrors: 1000,
          maximumParityRows: 8,
          maximumParityWork: 1000000,
        },
        maximumReadoutMeasurements: 6,
        kernelCaps: { maximumSearchWork: 10000000, maximumReplayWork: 10000000 },
      };
    const p = scheduler.inspectPendingFiniteStabilizerCompressedRecoveryPlan(high.id, input);
    assert.equal(p.admittedOnExactIdealModel, true);
    const q = scheduler.revalidatePendingFiniteStabilizerCompressedRecoveryPlan(high.id, input, p);
    assert.equal(q.certificate?.minimumLinearParityMeasurements, 6);
    assert.equal(q.certificate?.selectedSignedMeasurements.length, 6);
    assert.equal(
      scheduler.inspectPendingFiniteStabilizerCompressedRecoveryPlan(high.id, {
        ...input,
        maximumReadoutMeasurements: 5,
      }).admittedOnExactIdealModel,
      false,
    );
    scheduler.submitTask(makeTask('shor-new', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingFiniteStabilizerCompressedRecoveryPlan(high.id, input, p)
        .certificate,
      null,
    );
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

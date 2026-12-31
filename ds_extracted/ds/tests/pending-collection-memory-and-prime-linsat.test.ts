import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
test('actual highest ready coherent collection task needs peak memory rather than input storage size', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('memory-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('memory-low', 'quantum', 'low')),
      input = {
        model: { inaccessibleDimension: 8, portDimension: 2, resets: 15, maximumProfileRows: 32 },
        maximumMemoryQubits: 7,
      };
    assert.throws(
      () => scheduler.inspectPendingExactCollectionMemoryProfile(low.id, input),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingExactCollectionMemoryProfile(high.id, input);
    assert.equal(p.admittedOnDeclaredModel, true);
    const rec = scheduler.revalidatePendingExactCollectionMemoryProfile(high.id, input, p);
    assert.equal(rec.certificate?.peakMemoryDimension, 114);
    assert.equal(rec.certificate?.minimumMemoryQubits, 7);
    assert.equal(
      scheduler.inspectPendingExactCollectionMemoryProfile(high.id, {
        ...input,
        maximumMemoryQubits: 6,
      }).admittedOnDeclaredModel,
      false,
    );
    scheduler.submitTask(makeTask('memory-new', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingExactCollectionMemoryProfile(high.id, input, p).certificate,
      null,
    );
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});
test('actual highest ready modular Pauli constraint task admits minimal qutrit labels only under cap', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('prime-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('prime-low', 'quantum', 'low')),
      input = {
        model: {
          prime: 3,
          commutation: [
            [0, 2, 0],
            [1, 0, 1],
            [0, 2, 0],
          ],
          equations: [{ coefficients: [1, 0, 2], target: 1 }],
          maximumAlgebraWork: 100000,
        },
        maximumPauliQudits: 1,
      };
    assert.throws(
      () => scheduler.inspectPendingPrimePrescribedCommutationLinSat(low.id, input),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingPrimePrescribedCommutationLinSat(high.id, input);
    assert.equal(p.admittedOnDeclaredModel, true);
    assert.equal(
      scheduler.revalidatePendingPrimePrescribedCommutationLinSat(high.id, input, p).certificate
        ?.minimumPauliQudits,
      1,
    );
    assert.equal(
      scheduler.inspectPendingPrimePrescribedCommutationLinSat(high.id, {
        ...input,
        maximumPauliQudits: 0,
      }).admittedOnDeclaredModel,
      false,
    );
    const bad = {
      ...input,
      model: {
        ...input.model,
        equations: [...input.model.equations, { coefficients: [1, 0, 2], target: 2 }],
      },
    };
    assert.equal(
      scheduler.inspectPendingPrimePrescribedCommutationLinSat(high.id, bad)
        .admittedOnDeclaredModel,
      false,
    );
    scheduler.submitTask(makeTask('prime-new', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingPrimePrescribedCommutationLinSat(high.id, input, p).certificate,
      null,
    );
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

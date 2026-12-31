import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ProgressiveCnotQsmDynamicComparisonRequest } from '../src/research/progressive-cnot-qsm-dynamic-comparison.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
test('live highest-ready CNOT compiler/QSM comparison admits exact resource-qualified rewrite only', () => {
  const r: ProgressiveCnotQsmDynamicComparisonRequest = {
    compiler: {
      qubitCount: 3,
      placement: ['A', 'B', 'B'],
      gates: [
        { control: 1, target: 2 },
        { control: 0, target: 1 },
        { control: 0, target: 1 },
        { control: 1, target: 2 },
      ],
      remoteGatePenalty: 9,
      maximumStates: 1000,
      maximumTransitions: 10000,
      maximumRegionGates: 2,
      maximumRegions: 20,
      maximumAggregateTransitionBudget: 200000,
    },
    qsm: {
      sites: [
        {
          id: 'A',
          maximumDataQubits: 1,
          maximumLiveDestinationAuxiliaries: 1,
          maximumTotalResidentQubits: 2,
        },
        {
          id: 'B',
          maximumDataQubits: 3,
          maximumLiveDestinationAuxiliaries: 1,
          maximumTotalResidentQubits: 3,
        },
      ],
      directBellLinks: [{ a: 'A', b: 'B' }],
      declaredCnotDurationTicks: 1,
      maximumAccessWork: 10000,
      maximumTraceWork: 10000,
      maximumSearchNodes: 10000,
      maximumCompletePlans: 4096,
      maximumAggregateTraceWork: 100000000,
    },
  };

  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('CNOT QSM high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('CNOT QSM low', 'quantum', 'low')),
      input = { model: r, maximumIdealDirectBellPairs: 0 };
    assert.throws(
      () => scheduler.inspectPendingProgressiveCnotQsmDynamicComparison(low.id, input),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingProgressiveCnotQsmDynamicComparison(high.id, input);
    assert.equal(p.admittedOnDeclaredModel, true);
    assert.equal(p.selectedPairs, 0);
    assert.equal(
      scheduler.revalidatePendingProgressiveCnotQsmDynamicComparison(high.id, input, p).certificate
        ?.metrics.selected,
      'optimized',
    );
    scheduler.submitTask(makeTask('new critical CNOT QSM', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingProgressiveCnotQsmDynamicComparison(high.id, input, p).certificate,
      null,
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

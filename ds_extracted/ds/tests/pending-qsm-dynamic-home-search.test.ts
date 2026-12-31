import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FiniteQsmDynamicHomeSearchRequest } from '../src/research/finite-qsm-dynamic-home-search.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
test('live highest ready dynamic QSM search binds exact ideal Bell cap and stale ready snapshot', () => {
  const r: FiniteQsmDynamicHomeSearchRequest = {
    common: {
      access: {
        objectIds: ['a', 'b', 'c'],
        maximumWork: 10000,
        operations: [
          { id: 'ab', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
          { id: 'ac', gate: 'cx', operands: ['a', 'c'], durationTicks: 1 },
          { id: 'h', gate: 'h', operands: ['a'], durationTicks: 1 },
          { id: 'again', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
        ],
      },
      initialObjectHomes: [
        { objectId: 'a', siteId: 'A' },
        { objectId: 'b', siteId: 'B' },
        { objectId: 'c', siteId: 'B' },
      ],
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
      maximumWork: 10000,
    },
    executionOrder: ['ab', 'ac', 'h', 'again'],
    maximumSearchNodes: 10000,
    maximumCompletePlans: 4096,
    maximumAggregateTraceWork: 100000000,
  };

  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('dynamic-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('dynamic-low', 'quantum', 'low')),
      input = { model: r, maximumIdealDirectBellPairs: 1 };
    assert.throws(
      () => scheduler.inspectPendingQsmDynamicHomeSearch(low.id, input),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingQsmDynamicHomeSearch(high.id, input);
    assert.equal(p.admittedOnDeclaredModel, true);
    assert.equal(
      scheduler.revalidatePendingQsmDynamicHomeSearch(high.id, input, p).certificate?.selected
        .totalIdealDirectBellPairs,
      1,
    );
    const q = scheduler.inspectPendingQsmDynamicHomeSearch(high.id, {
      ...input,
      maximumIdealDirectBellPairs: 0,
    });
    assert.equal(q.admittedOnDeclaredModel, false);
    scheduler.submitTask(makeTask('dynamic-new', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingQsmDynamicHomeSearch(high.id, input, p).certificate,
      null,
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

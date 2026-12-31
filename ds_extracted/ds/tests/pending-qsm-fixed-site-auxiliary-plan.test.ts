import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type FiniteQsmFixedSiteAuxiliaryPlanRequest } from '../src/research/finite-qsm-fixed-site-auxiliary-plan.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const r: FiniteQsmFixedSiteAuxiliaryPlanRequest = {
  access: {
    objectIds: ['a', 'b', 'c', 'd'],
    maximumWork: 10000,
    operations: [
      { id: 'init', gate: 'h', operands: ['a'], durationTicks: 1 },
      { id: 'ab', gate: 'cx', operands: ['a', 'b'], durationTicks: 2 },
      { id: 'ac', gate: 'cx', operands: ['a', 'c'], durationTicks: 2 },
      { id: 'fence', gate: 'h', operands: ['a'], durationTicks: 1 },
      { id: 'again', gate: 'cx', operands: ['a', 'b'], durationTicks: 2 },
      { id: 'other', gate: 'cx', operands: ['d', 'c'], durationTicks: 2 },
      { id: 'last', gate: 'cx', operands: ['a', 'c'], durationTicks: 2 },
    ],
  },
  sites: [
    { id: 'home', maximumLiveDestinationAuxiliaries: 0 },
    { id: 'remote', maximumLiveDestinationAuxiliaries: 1 },
  ],
  directBellLinks: [{ a: 'home', b: 'remote' }],
  objectHomes: [
    { objectId: 'a', siteId: 'home' },
    { objectId: 'd', siteId: 'home' },
    { objectId: 'b', siteId: 'remote' },
    { objectId: 'c', siteId: 'remote' },
  ],
  executionOrder: ['init', 'ab', 'ac', 'fence', 'again', 'other', 'last'],
  operationSites: [
    { operationId: 'init', siteId: 'home' },
    { operationId: 'ab', siteId: 'remote' },
    { operationId: 'ac', siteId: 'remote' },
    { operationId: 'fence', siteId: 'home' },
    { operationId: 'again', siteId: 'remote' },
    { operationId: 'other', siteId: 'remote' },
    { operationId: 'last', siteId: 'remote' },
  ],
  maximumPlannerWork: 100000,
};

test('actual highest-ready scheduler binds QSM trace, ideal pair cap and live priority without dispatch', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('QSM high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('QSM low', 'quantum', 'low')),
      input = { model: r, maximumIdealDirectBellPairs: 4 };
    assert.throws(
      () => scheduler.inspectPendingQsmFixedSiteAuxiliaryPlan(low.id, input),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingQsmFixedSiteAuxiliaryPlan(high.id, input);
    assert.equal(p.admittedOnDeclaredModel, true);
    assert.equal(
      scheduler.revalidatePendingQsmFixedSiteAuxiliaryPlan(high.id, input, p).certificate
        ?.idealDirectBellPairs,
      4,
    );
    const cap = { ...input, maximumIdealDirectBellPairs: 3 },
      q = scheduler.inspectPendingQsmFixedSiteAuxiliaryPlan(high.id, cap);
    assert.equal(q.admittedOnDeclaredModel, false);
    assert.equal(
      scheduler.revalidatePendingQsmFixedSiteAuxiliaryPlan(high.id, cap, q).certificate,
      null,
    );
    scheduler.submitTask(makeTask('new critical QSM', 'quantum', 'critical'));
    assert.equal(
      scheduler.revalidatePendingQsmFixedSiteAuxiliaryPlan(high.id, input, p).certificate,
      null,
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FiniteRobustBellChoiceTicketArtifactRequest } from '../src/core/qpu/finite-robust-bell-choice-ticket-artifact.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask } from './helpers/fixtures.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r: FiniteRobustBellChoiceTicketArtifactRequest = {
  game: {
    actions: ['A', 'B', 'C'].map((id) => ({ id, ticks: 1, physicalQubits: 1 })),
    scenarios: ['A', 'B', 'C'].map((id, i) => ({
      id,
      successByAction: Array.from({ length: 3 }, (_, j) => f(i === j ? 1 : 0)),
    })),
    maximumTicks: 1,
    maximumQubitTicks: 1,
    maximumPhysicalQubits: 1,
    scenarioSelection: 'oblivious-to-random-ticket',
    maximumBasisCombinations: 10000,
    maximumSolveWork: 100000,
    maxRationalBits: 256,
  },
  maximumTicketDenominator: 10,
};

test('live highest ready priority conditional Bell ticket plan resolves only caller ticket and rechecks stale snapshot', () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, maxConcurrentTasks: 1 },
  });
  try {
    const high = scheduler.submitTask(makeTask('Bell-high', 'quantum', 'critical')),
      low = scheduler.submitTask(makeTask('Bell-low', 'quantum', 'low'));
    assert.throws(
      () => scheduler.inspectPendingFiniteRobustBellTicketPlan(low.id, r),
      /below the current highest/,
    );
    const p = scheduler.inspectPendingFiniteRobustBellTicketPlan(high.id, r);
    assert.equal(p.replay.certificate?.ticketDenominator, 3);
    const result = scheduler.resolvePendingFiniteRobustBellTicket(high.id, r, p, 2);
    assert.equal(result.certificate?.action.actionId, 'C');
    assert.equal(result.certificate?.physicalActionDispatched, false);
    scheduler.submitTask(makeTask('new critical', 'quantum', 'critical'));
    assert.equal(
      scheduler.resolvePendingFiniteRobustBellTicket(high.id, r, p, 2).status,
      'pending-conditional-Bell-ticket-proof-withheld',
    );
    assert.ok(scheduler.getTasks().every((t) => t.status === 'pending'));
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

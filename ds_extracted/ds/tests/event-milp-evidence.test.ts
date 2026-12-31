import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  verifyEventMilpBaseline,
  type EventMilpArtifact,
} from '../src/research/event-milp-evidence.js';
import {
  evaluateEventScheduleGap,
  scheduleEventDrivenOperations,
  type EventDrivenOperation,
} from '../src/research/event-driven-scheduling.js';
import { compareSchedulingResults } from '../src/research/scheduling-baseline-report.js';
const harder: EventDrivenOperation[] = [
  { id: '0', durationCycles: 5, resources: ['a'], priority: 0 },
  { id: '1', durationCycles: 4, resources: ['a', 'b'], priority: 0 },
  { id: '2', durationCycles: 2, resources: ['a', 'b'], priority: 1 },
  { id: '3', durationCycles: 1, resources: ['b'], dependencies: ['0'], priority: 4 },
  { id: '4', durationCycles: 4, resources: ['a', 'b'], dependencies: ['2'], priority: 4 },
];
function artifact(ops: readonly EventDrivenOperation[]): EventMilpArtifact {
  const schedule = scheduleEventDrivenOperations(ops),
    gap = evaluateEventScheduleGap(ops, schedule);
  return {
    backend: 'milp',
    solver: 'test-artifact',
    scipyVersion: 'synthetic',
    objectiveSense: 'minimize',
    problemDigest: gap.problemDigest,
    objective: schedule.makespanCycles,
    objectiveBound: Number(gap.lowerBoundCycles),
    feasible: true,
    provenOptimal: gap.status === 'proven-optimal',
    solverReportedOptimal: true,
    solverStatus: 0,
    solverDualBound: schedule.makespanCycles,
    solverMipGap: 0,
    solverTimeMs: 1,
    wallClockMs: 2,
    timeLimitSeconds: 10,
    schedule,
  };
}
test('solver status is distinct from independent proof and exact crosscheck can strengthen the bound', () => {
  const a = artifact(harder),
    unverified = verifyEventMilpBaseline(harder, a);
  assert.equal(unverified.proofMethod, 'unverified');
  assert.equal(unverified.baseline.provenOptimal, false);
  assert.equal(unverified.externalSolverReportedOptimal, true);
  const verified = verifyEventMilpBaseline(harder, a, 10000);
  assert.equal(verified.proofMethod, 'exact-search');
  assert.equal(verified.baseline.provenOptimal, true);
  assert.equal(verified.baseline.objectiveBound, 16);
  const comparison = compareSchedulingResults(verified.baseline, {
    objective: 16,
    objectiveSense: 'minimize',
    problemDigest: verified.scheduleEvidence.problemDigest,
    feasible: true,
    wallClockMs: 1,
    resourceCost: {},
  });
  assert.equal(comparison.quantumMatchesProvenOptimum, true);
  assert.equal(comparison.advantageClaimAllowed, false);
  assert.throws(
    () => verifyEventMilpBaseline(harder, { ...a, problemDigest: 'wrong' }),
    /identity/,
  );
  assert.throws(
    () =>
      verifyEventMilpBaseline(harder, { ...a, schedule: { ...a.schedule!, makespanCycles: 1 } }),
    /makespan/,
  );
});
test('rejects contradicted solver optimum but retains a feasible timed-out baseline with an independent gap', () => {
  const ops: EventDrivenOperation[] = [
    { id: '0', durationCycles: 1, resources: ['a', 'b'], priority: 0 },
    { id: '1', durationCycles: 2, resources: ['a', 'b'], priority: 1 },
    { id: '2', durationCycles: 2, resources: ['a', 'b'], dependencies: ['1'], priority: 4 },
    { id: '3', durationCycles: 4, resources: ['a'], priority: 3 },
    { id: '4', durationCycles: 2, resources: ['b'], dependencies: ['0'], priority: 2 },
  ];
  const a = artifact(ops);
  assert.equal(a.objective, 11);
  assert.throws(() => verifyEventMilpBaseline(ops, a, 10000), /contradicts/);
  const stopped = verifyEventMilpBaseline(
    ops,
    { ...a, solverReportedOptimal: false, solverStatus: 1, solverMipGap: 0.2, solverDualBound: 9 },
    10000,
  );
  assert.equal(stopped.baseline.objective, 11);
  assert.equal(stopped.baseline.objectiveBound, 9);
  assert.equal(stopped.baseline.provenOptimal, false);
});

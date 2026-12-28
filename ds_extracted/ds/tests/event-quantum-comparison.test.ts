import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareEventQuantumSchedule } from '../src/research/event-quantum-comparison.js';
import {
  eventScheduleProblemDigest,
  scheduleEventDrivenOperations,
  type EventDrivenOperation,
} from '../src/research/event-driven-scheduling.js';
import { solveExactEventSchedule } from '../src/research/exact-event-scheduling.js';
const operations: EventDrivenOperation[] = [
  { id: '0', durationCycles: 1, resources: ['a', 'b'], priority: 0 },
  { id: '1', durationCycles: 2, resources: ['a', 'b'], priority: 1 },
  { id: '2', durationCycles: 2, resources: ['a', 'b'], dependencies: ['1'], priority: 4 },
  { id: '3', durationCycles: 4, resources: ['a'], priority: 3 },
  { id: '4', durationCycles: 2, resources: ['b'], dependencies: ['0'], priority: 2 },
];
const fixture = {
  operations,
  maxClassicalNodes: 10000,
  candidateSchedule: scheduleEventDrivenOperations(operations),
  candidateWallClockMs: 1,
  candidateResources: { logicalQubits: 3, twoQubitGates: 5 },
  evidenceOrigin: 'synthetic' as const,
};
test('verified candidate and exact local baseline bind to one minimization digest without granting advantage', () => {
  const r = compareEventQuantumSchedule(fixture);
  assert.equal(r.problemDigest, eventScheduleProblemDigest(operations));
  assert.equal(r.comparison.baseline.problemDigest, r.comparison.quantum.problemDigest);
  assert.equal(r.comparison.baseline.objective, 9);
  assert.equal(r.comparison.quantum.objective, 11);
  assert.equal(r.comparison.quantumAbsoluteGapUpperBound, 2);
  assert.equal(r.comparison.conclusion, 'classical-baseline-wins');
  assert.equal(r.comparison.advantageClaimAllowed, false);
  assert.ok(r.comparison.baseline.wallClockMs >= 0);
  const optimum = solveExactEventSchedule({ operations, maxNodes: 10000 });
  const matched = compareEventQuantumSchedule({ ...fixture, candidateSchedule: optimum.schedule });
  assert.equal(matched.comparison.quantumMatchesProvenOptimum, true);
  const incomplete = compareEventQuantumSchedule({
    ...fixture,
    maxClassicalNodes: 1,
    candidateSchedule: optimum.schedule,
  });
  assert.equal(incomplete.comparison.baseline.provenOptimal, false);
  assert.equal(incomplete.candidateMakespanEvidence.status, 'proven-optimal');
  assert.equal(incomplete.comparison.quantumAbsoluteGapUpperBound, 0);
  assert.equal(incomplete.comparison.advantageClaimAllowed, false);
});
test('rejects forged timeline and invalid resource evidence before promotion', () => {
  assert.throws(
    () =>
      compareEventQuantumSchedule({
        ...fixture,
        candidateSchedule: { ...fixture.candidateSchedule, makespanCycles: 1 },
      }),
    /makespan/,
  );
  assert.throws(
    () => compareEventQuantumSchedule({ ...fixture, candidateResources: { logicalQubits: -1 } }),
    /integer/,
  );
});

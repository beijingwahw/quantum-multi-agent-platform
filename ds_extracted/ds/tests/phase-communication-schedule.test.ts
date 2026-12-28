import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  planPhaseCommunicationSchedule,
  type PhaseCommunicationRequest,
} from '../src/research/phase-communication-schedule.js';
import {
  verifyPhaseRewrite,
  type ExactPhaseRotation,
} from '../src/research/exact-phase-rewrite.js';
function rotation(
  id: string,
  qubits: number[],
  axis: 'X' | 'Y' | 'Z' = 'Z',
  control: number | null = null,
): ExactPhaseRotation {
  return {
    kind: 'rotation',
    id,
    quarterTurns: 3,
    control,
    support: qubits.map((qubit) => ({ qubit, axis })),
  };
}
const request: PhaseCommunicationRequest = {
  physicalQubits: 4,
  operations: [rotation('a', [0, 1]), rotation('single', [2]), rotation('b', [2, 3])],
  timings: [
    { id: 'a', durationCycles: 1 },
    { id: 'single', durationCycles: 3 },
    { id: 'b', durationCycles: 1 },
  ],
  maxCommutationChecks: 10,
};

test('moves exact commuting interaction across a long single-qubit layer and packs communication cycles', () => {
  const plan = planPhaseCommunicationSchedule(request);
  assert.equal(plan.baseline.communicationActiveCycles, 2);
  assert.equal(plan.candidate.communicationActiveCycles, 1);
  assert.equal(plan.baseline.timeline.makespanCycles, 4);
  assert.equal(plan.candidate.timeline.makespanCycles, 4);
  assert.equal(plan.baseline.makespanEvidence.status, 'proven-optimal');
  assert.equal(plan.baseline.makespanEvidence.precedenceLowerBoundCycles, '4');
  assert.equal(plan.candidate.makespanEvidence.status, 'proven-optimal');
  assert.equal(plan.candidate.makespanEvidence.precedenceLowerBoundCycles, '3');
  assert.equal(plan.candidate.makespanEvidence.lowerBoundCycles, '4');
  assert.notEqual(
    plan.candidate.makespanEvidence.problemDigest,
    plan.baseline.makespanEvidence.problemDigest,
  );
  assert.equal(plan.candidate.communicationStartStages, 1);
  assert.equal(plan.selected, 'candidate');
  assert.equal(plan.relaxedOverlappingPrecedencePairs, 1);
  assert.deepEqual(
    plan.candidate.permutation.operations.map((op) => op.id),
    ['a', 'b', 'single'],
  );
  assert.equal(verifyPhaseRewrite(request.operations, plan.candidate.permutation).valid, true);
  assert.equal(verifyPhaseRewrite(request.operations, plan.baseline.permutation).valid, true);
});

test('retains noncommuting and controlled-projector dependencies, and honors explicit check cap', () => {
  const noncommuting = {
    ...request,
    operations: [request.operations[0]!, rotation('single', [2], 'X'), request.operations[2]!],
  };
  const safe = planPhaseCommunicationSchedule(noncommuting);
  assert.equal(safe.selected, 'baseline');
  assert.equal(safe.candidate.communicationActiveCycles, 2);
  assert.equal(safe.relaxedOverlappingPrecedencePairs, 0);
  const controlled = {
    ...request,
    operations: [rotation('a', [0]), rotation('single', [2], 'X'), rotation('b', [3], 'Z', 2)],
  };
  const controlledPlan = planPhaseCommunicationSchedule(controlled);
  assert.equal(controlledPlan.relaxedOverlappingPrecedencePairs, 0);
  assert.equal(controlledPlan.selected, 'baseline');
  const capped = planPhaseCommunicationSchedule({ ...request, maxCommutationChecks: 0 });
  assert.equal(capped.selected, 'baseline');
  assert.equal(capped.commutationChecks, 0);
  assert.equal(capped.budgetConservativePairs, 1);
});

test('keeps an opaque barrier across all qubits and validates timing/resource identity', () => {
  const operations = [
    request.operations[0]!,
    { kind: 'opaque' as const, id: 'single', instructionDigest: 'opaque' },
    request.operations[2]!,
  ];
  const barrier = planPhaseCommunicationSchedule({ ...request, operations });
  assert.equal(barrier.selected, 'baseline');
  assert.equal(barrier.candidate.timeline.makespanCycles, 5);
  assert.deepEqual(
    barrier.candidate.permutation.operations.map((op) => op.id),
    ['a', 'single', 'b'],
  );
  assert.throws(
    () => planPhaseCommunicationSchedule({ ...request, timings: request.timings.slice(0, 2) }),
    /Timing identities/,
  );
  assert.throws(
    () =>
      planPhaseCommunicationSchedule({
        ...request,
        timings: [...request.timings.slice(0, 2), { id: 'single', durationCycles: 1 }],
      }),
    /duplicate/,
  );
  assert.throws(
    () =>
      planPhaseCommunicationSchedule({
        ...request,
        timings: [...request.timings.slice(0, 2), { id: 'b', durationCycles: 0 }],
      }),
    /timing/,
  );
  assert.throws(
    () => planPhaseCommunicationSchedule({ ...request, physicalQubits: 3 }),
    /resource bound/,
  );
  assert.throws(
    () => planPhaseCommunicationSchedule({ ...request, maxCommutationChecks: -1 }),
    /budget/,
  );
});

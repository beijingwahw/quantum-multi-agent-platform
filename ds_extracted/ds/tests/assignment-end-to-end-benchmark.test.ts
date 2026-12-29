import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAssignmentEndToEndBenchmark as evaluate,
  type AssignmentEndToEndBenchmarkRequest,
} from '../src/research/assignment-end-to-end-benchmark.js';
import {
  assignmentObjectiveDigest,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const problem: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[1, 2]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 5,
  penaltyCapacity: 5,
};
const r: AssignmentEndToEndBenchmarkRequest = {
  contextId: 'benchmark',
  problem,
  problemDigest: assignmentObjectiveDigest(problem, 'hardware-qubo'),
  frozenTargetId: 'independent',
  targetWelfareUnits: exactBinary64Units(2).toString(),
  targetFrozenEpochMs: 1,
  evaluationStartEpochMs: 2,
  tickUnit: 'tick',
  budgetTicks: 10,
  quantum: {
    id: 'q',
    family: 'quantum-hybrid',
    evidenceOrigin: 'synthetic',
    timingScope: 'full-user-elapsed',
    excludedPhases: [],
    attempts: [
      {
        trialId: 't1',
        outcome: 'completed',
        startTick: 0,
        endTick: 12,
        phases: [
          { phase: 'preprocess', startTick: 0, endTick: 1 },
          { phase: 'queue', startTick: 1, endTick: 7 },
          { phase: 'qpu-execution', startTick: 7, endTick: 8 },
          { phase: 'postprocess', startTick: 8, endTick: 12 },
        ],
        assignment: [1],
        qpuExecutions: 1,
        cpuWorkers: 1,
        gpuWorkers: 0,
      },
    ],
  },
  classical: {
    id: 'c',
    family: 'classical',
    evidenceOrigin: 'synthetic',
    timingScope: 'full-user-elapsed',
    excludedPhases: [],
    attempts: [
      {
        trialId: 't1',
        outcome: 'completed',
        startTick: 0,
        endTick: 9,
        phases: [{ phase: 'classical-solver', startTick: 0, endTick: 9 }],
        assignment: [1],
        qpuExecutions: 0,
        cpuWorkers: 4,
        gpuWorkers: 0,
      },
    ],
  },
  confidence: 0.95,
  maxExactDiscordant: 100,
  assumption: 'declared-iid-matched-trials',
  maxWork: 1000,
};
test('queue and postprocessing matter: quantum target misses the wall-budget despite fast QPU interval', () => {
  const a = evaluate(r);
  assert.equal(a.quantum.attempts[0]?.durationTicks, 12);
  assert.equal(a.quantum.attempts[0]?.hit, false);
  assert.equal(a.classical.attempts[0]?.hit, true);
  assert.equal(a.statistics.pairedSuccessDifference, -1);
  assert.equal(a.quantumAdvantageClaimAllowed, false);
});
test('gaps, target chronology, crossed scope and invalid assignment evidence cannot be treated as success', () => {
  const trial = r.quantum.attempts[0]!;
  assert.throws(
    () =>
      evaluate({
        ...r,
        quantum: {
          ...r.quantum,
          attempts: [{ ...trial, phases: trial.phases.filter((p) => p.phase !== 'queue') }],
        },
      }),
    /unaccounted/,
  );
  assert.throws(() => evaluate({ ...r, targetFrozenEpochMs: 2 }), /context/);
  assert.throws(
    () => evaluate({ ...r, classical: { ...r.classical, timingScope: 'solver-service-only' } }),
    /context/,
  );
  const q = evaluate({
    ...r,
    budgetTicks: 20,
    quantum: { ...r.quantum, attempts: [{ ...trial, assignment: [3] }] },
  });
  assert.equal(q.quantum.attempts[0]?.feasible, false);
  assert.equal(q.quantum.attempts[0]?.hit, false);
});

test('failed before device execution remains an explicitly charged unsuccessful matched trial', () => {
  const t = r.quantum.attempts[0]!;
  const a = evaluate({
    ...r,
    quantum: {
      ...r.quantum,
      attempts: [
        {
          ...t,
          outcome: 'timeout',
          endTick: 10,
          phases: [{ phase: 'queue', startTick: 0, endTick: 10 }],
          assignment: null,
          qpuExecutions: 0,
        },
      ],
    },
  });
  assert.equal(a.quantum.attempts[0]?.hit, false);
  assert.equal(a.quantum.attempts[0]?.durationTicks, 10);
  assert.equal(a.statistics.totalShots, 1);
});

test('overlapping compile and preprocessing are not double-counted as wall time', () => {
  const t = r.quantum.attempts[0]!;
  const a = evaluate({
    ...r,
    quantum: {
      ...r.quantum,
      attempts: [{ ...t, phases: [...t.phases, { phase: 'compile', startTick: 0, endTick: 1 }] }],
    },
  });
  assert.equal(a.quantum.attempts[0]?.durationTicks, 12);
  assert.equal(a.quantum.attempts[0]?.phaseTickSum, '13');
});

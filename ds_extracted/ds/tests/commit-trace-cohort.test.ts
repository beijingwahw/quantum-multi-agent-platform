import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCommitTraceCohort,
  type CommitTraceCohortRequest,
} from '../src/research/commit-trace-cohort.js';
import {
  digestCommitArbitrationPolicy,
  digestCommitSyndromeRecords,
  digestCommitEstimate,
  type CommitArbitrationRequest,
  type CommitArbitrationPolicy,
} from '../src/research/commit-arbitration-trace.js';
const p = (numerator: number, denominator = 100) => ({ numerator, denominator });
const policy: CommitArbitrationPolicy = {
  policyId: 'policy',
  modelDigest: 'model',
  fastDecoderId: 'f',
  slowDecoderId: 's',
  allowFastFallback: true,
  deadlineBehavior: 'allow-late-with-miss',
  deadlineTicks: 3,
  tickUnit: 'cycle',
  timingOrigin: 'readout',
  dependentActionEndpoint: 'basis',
};
function trace(
  executionId: string,
  decisionId: string,
  variant: 'fast' | 'slow' | 'late' | 'abort' | 'missing',
): CommitArbitrationRequest {
  const requiredRecords = [{ id: 's1', readyTick: 11, contentDigest: executionId + decisionId }];
  const base = { executionId, decisionId, originTick: 10, policy, requiredRecords };
  const e = {
    kind: 'estimate' as const,
    tick: 11,
    path: 'fast' as const,
    revision: 1,
    decoderId: 'f',
    bit: 0 as const,
    syndromeDigest: digestCommitSyndromeRecords(requiredRecords),
    policyDigest: digestCommitArbitrationPolicy(policy),
  };
  const slow = { ...e, path: 'slow' as const, decoderId: 's', tick: 12, bit: 1 as const };
  if (variant === 'missing') return { ...base, events: [e] };
  if (variant === 'abort') return { ...base, events: [e, { kind: 'abort', tick: 13 }] };
  const chosen = variant === 'slow' ? slow : e,
    action = variant === 'late' ? 14 : 13;
  const dispatch = {
    kind: 'dispatch' as const,
    tick: action,
    selectedEstimateDigest: digestCommitEstimate(executionId, decisionId, chosen),
    dispatchedBit: chosen.bit,
  };
  return {
    ...base,
    events: variant === 'slow' ? [e, slow, dispatch] : [e, dispatch, { ...slow, tick: action + 1 }],
  };
}
function make(n: number): CommitTraceCohortRequest {
  return {
    workloadId: 'workload',
    cohortId: 'holdout',
    modelDigest: 'model',
    tickUnit: 'cycle',
    policyFrozenEpochMs: 1,
    cohortStartEpochMs: 2,
    cohortEndEpochMs: 3,
    evidenceOrigin: 'synthetic',
    assumption: 'declared-iid-stationary-complete-workloads',
    confidenceFailure: p(5),
    workloadFailureBudget: p(30),
    logicalFailureAllocation: p(10),
    decisions: [
      { id: 'a', policy, conditionalMissAllocation: p(10) },
      { id: 'b', policy, conditionalMissAllocation: p(10) },
    ],
    executions: Array.from({ length: n }, (_, i) => ({
      id: String(i),
      result: 'ok',
      decisions: [
        { decisionId: 'a', required: true, trace: trace(String(i), 'a', 'fast') },
        { decisionId: 'b', required: true, trace: trace(String(i), 'b', 'slow') },
      ],
    })),
  };
}
test('complete causal trace cohort yields the declared held-out whole-workload gate, not per-path accuracy', () => {
  const result = evaluateCommitTraceCohort(make(2000));
  assert.equal(result.cohort.status, 'within-declared-confidence-budget');
  assert.equal(result.replay.fast, 2000);
  assert.equal(result.replay.slow, 2000);
  assert.equal(result.replay.lateDisagreements, 2000);
  assert.equal(result.cohort.observedCombinedFailures, 0);
  assert.equal(evaluateCommitTraceCohort(make(2)).cohort.status, 'not-certified');
});
test('required missing, late and abort traces contribute to conditional and union misses', () => {
  const r = make(1000);
  const executions = [...r.executions];
  executions[0] = {
    id: '0',
    result: 'wrong',
    decisions: [
      { decisionId: 'a', required: true, trace: trace('0', 'a', 'late') },
      { decisionId: 'b', required: true, trace: trace('0', 'b', 'missing') },
    ],
  };
  executions[1] = {
    id: '1',
    result: 'discarded',
    decisions: [
      { decisionId: 'a', required: true, trace: trace('1', 'a', 'abort') },
      { decisionId: 'b', required: false, trace: null },
    ],
  };
  const o = evaluateCommitTraceCohort({ ...r, executions });
  assert.equal(o.replay.aborted, 1);
  assert.equal(o.replay.unresolved, 1);
  assert.equal(o.cohort.runsWithMiss, 2);
  assert.equal(o.cohort.logicalOnTimeFailures, 0);
  assert.equal(o.cohort.decisionReports[0]!.misses, 2);
  assert.equal(o.cohort.decisionReports[1]!.required, 999);
  assert.equal(o.cohort.decisionReports[1]!.misses, 1);
});
test('trace cannot be transplanted, policy mutated, or aborted required decision declared ok', () => {
  const r = make(1),
    e = r.executions[0]!;
  assert.throws(
    () =>
      evaluateCommitTraceCohort({
        ...r,
        executions: [
          {
            ...e,
            decisions: [
              { decisionId: 'a', required: true, trace: trace('foreign', 'a', 'fast') },
              e.decisions[1]!,
            ],
          },
        ],
      }),
    /identity/,
  );
  assert.throws(
    () =>
      evaluateCommitTraceCohort({
        ...r,
        decisions: [
          { ...r.decisions[0]!, policy: { ...policy, allowFastFallback: false } },
          r.decisions[1]!,
        ],
      }),
    /identity/,
  );
  assert.throws(
    () =>
      evaluateCommitTraceCohort({
        ...r,
        executions: [
          {
            ...e,
            decisions: [
              { decisionId: 'a', required: true, trace: trace('0', 'a', 'abort') },
              e.decisions[1]!,
            ],
          },
        ],
      }),
    /Aborted/,
  );
  assert.throws(
    () =>
      evaluateCommitTraceCohort({
        ...r,
        executions: [{ ...e, decisions: [e.decisions[0]!, e.decisions[0]!] }],
      }),
    /Duplicate/,
  );
  assert.notEqual(
    evaluateCommitTraceCohort(r).traceEvidenceDigest,
    evaluateCommitTraceCohort({ ...r, executions: [{ ...e, result: 'wrong' }] })
      .traceEvidenceDigest,
  );
});

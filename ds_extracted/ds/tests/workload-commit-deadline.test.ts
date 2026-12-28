import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCommitDeadlineCohort,
  type CommitDeadlineCohort,
} from '../src/research/workload-commit-deadline.js';
const p = (numerator: number, denominator = 100) => ({ numerator, denominator });
const make = (n: number): CommitDeadlineCohort => ({
  workloadId: 'adaptive-workload',
  cohortId: 'held-out',
  tickUnit: 'ns',
  policyFrozenEpochMs: 1,
  cohortStartEpochMs: 2,
  cohortEndEpochMs: 3,
  modelDigest: 'decoder-target',
  policyDigest: 'frozen-policy',
  evidenceOrigin: 'synthetic',
  assumption: 'declared-iid-stationary-complete-workloads',
  confidenceFailure: p(5),
  workloadFailureBudget: p(30),
  logicalFailureAllocation: p(10),
  decisions: [
    {
      id: 'a',
      timingOrigin: 'final-readout-start',
      dependentActionEndpoint: 'basis-select',
      deadlineTicks: 10,
      conditionalMissAllocation: p(10),
    },
    {
      id: 'b',
      timingOrigin: 'final-readout-start',
      dependentActionEndpoint: 'correction-dispatch',
      deadlineTicks: 5,
      conditionalMissAllocation: p(10),
    },
  ],
  executions: Array.from({ length: n }, (_, i) => ({
    id: String(i),
    result: 'ok',
    commits: [
      { decisionId: 'a', required: true, timing: { startTick: 10, actionTick: 20 } },
      { decisionId: 'b', required: true, timing: { startTick: 20, actionTick: 25 } },
    ],
  })),
});
test('complete on-time boundary observations support confidence gate only with adequate exposure', () => {
  const good = evaluateCommitDeadlineCohort(make(2000));
  assert.equal(good.status, 'within-declared-confidence-budget');
  assert.equal(good.runsWithMiss, 0);
  assert.equal(good.logicalOnTimeFailures, 0);
  assert.equal(evaluateCommitDeadlineCohort(make(2)).status, 'not-certified');
});
test('missing required action and correlated late decisions remain in workload failure ledger', () => {
  const r = make(2000);
  const e = [...r.executions];
  e[0] = {
    id: '0',
    result: 'wrong',
    commits: [
      { decisionId: 'a', required: true, timing: { startTick: 10, actionTick: null } },
      { decisionId: 'b', required: true, timing: { startTick: 20, actionTick: 26 } },
    ],
  };
  e[1] = { ...e[1]!, result: 'discarded' };
  const o = evaluateCommitDeadlineCohort({ ...r, executions: e });
  assert.deepEqual(
    o.decisionReports.map((d) => d.misses),
    [1, 1],
  );
  assert.equal(o.runsWithMiss, 1);
  assert.equal(o.logicalOnTimeFailures, 1);
  assert.equal(o.observedCombinedFailures, 2);
});
test('unobserved decision cannot be certified and rare conditional misses cannot be diluted', () => {
  const r = make(2000);
  const e: Array<CommitDeadlineCohort['executions'][number]> = r.executions.map((x) => ({
    ...x,
    commits: [x.commits[0]!, { decisionId: 'b', required: false as const, timing: null }],
  }));
  assert.equal(evaluateCommitDeadlineCohort({ ...r, executions: e }).status, 'not-certified');
  e[0] = {
    ...e[0]!,
    commits: [
      e[0]!.commits[0]!,
      { decisionId: 'b', required: true, timing: { startTick: 20, actionTick: null } },
    ],
  };
  const report = evaluateCommitDeadlineCohort({ ...r, executions: e });
  assert.equal(report.decisionReports[1]!.required, 1);
  assert.equal(report.decisionReports[1]!.misses, 1);
  assert.equal(report.status, 'not-certified');
});
test('incomplete, duplicate and noncausal observations fail before confidence calculation', () => {
  const r = make(2),
    e = [...r.executions];
  assert.throws(
    () => evaluateCommitDeadlineCohort({ ...r, executions: [e[0]!, e[0]!] }),
    /incomplete|duplicate/,
  );
  assert.throws(
    () =>
      evaluateCommitDeadlineCohort({
        ...r,
        executions: [{ ...e[0]!, commits: [e[0]!.commits[0]!] }],
      }),
    /incomplete/,
  );
  assert.throws(
    () =>
      evaluateCommitDeadlineCohort({
        ...r,
        executions: [
          {
            ...e[0]!,
            commits: [
              { decisionId: 'a', required: true, timing: { startTick: 20, actionTick: 19 } },
              e[0]!.commits[1]!,
            ],
          },
        ],
      }),
    /Noncausal/,
  );
  assert.equal(
    evaluateCommitDeadlineCohort({ ...make(2000), workloadFailureBudget: p(20) }).status,
    'not-certified',
  );
});

test('policy freeze must precede the cohort and digest binds identity, units and outcomes', () => {
  const r = make(2000);
  const a = evaluateCommitDeadlineCohort(r);
  const b = evaluateCommitDeadlineCohort({ ...r, tickUnit: 'cycle' });
  assert.notEqual(a.evidenceDigest, b.evidenceDigest);
  assert.throws(
    () => evaluateCommitDeadlineCohort({ ...r, policyFrozenEpochMs: r.cohortStartEpochMs }),
    /cohort/,
  );
  for (const d of a.decisionReports) {
    const u = Number(d.conditionalMissUpper.numerator) / Number(d.conditionalMissUpper.denominator);
    const exactHoeffding = Math.sqrt(Math.log((r.decisions.length + 2) / 0.05) / (2 * d.required));
    assert.ok(u >= exactHoeffding && u < 0.1);
  }
});

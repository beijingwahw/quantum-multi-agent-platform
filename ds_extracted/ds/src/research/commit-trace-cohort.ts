import { createHash } from 'node:crypto';
import {
  digestCommitArbitrationPolicy,
  verifyCommitArbitrationTrace,
  type CommitArbitrationPolicy,
  type CommitArbitrationRequest,
} from './commit-arbitration-trace.js';
import {
  evaluateCommitDeadlineCohort,
  type CommitDeadlineCohort,
} from './workload-commit-deadline.js';

type CohortDecision = CommitDeadlineCohort['decisions'][number];
type CohortExecution = CommitDeadlineCohort['executions'][number];
type BoundTrace =
  | { readonly decisionId: string; readonly required: false; readonly trace: null }
  | {
      readonly decisionId: string;
      readonly required: true;
      readonly trace: CommitArbitrationRequest;
    };
export interface CommitTraceCohortRequest extends Omit<
  CommitDeadlineCohort,
  'policyDigest' | 'decisions' | 'executions'
> {
  readonly decisions: ReadonlyArray<{
    readonly id: string;
    readonly policy: CommitArbitrationPolicy;
    readonly conditionalMissAllocation: CohortDecision['conditionalMissAllocation'];
  }>;
  readonly executions: ReadonlyArray<{
    readonly id: string;
    readonly result: CohortExecution['result'];
    readonly decisions: readonly BoundTrace[];
  }>;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
/** Source-bound workload evaluation: required timings are obtained only from
 * replayed, causally valid frozen-policy traces. No independent per-path
 * accuracy or independence is inferred from timing or disagreement. */
export function evaluateCommitTraceCohort(r: CommitTraceCohortRequest) {
  if (
    r.decisions.length < 1 ||
    r.decisions.length > 1024 ||
    r.executions.length < 1 ||
    r.executions.length * r.decisions.length > 100_000 ||
    !id(r.modelDigest) ||
    !id(r.tickUnit)
  )
    throw new RangeError('Invalid bounded trace cohort');
  const defs = new Map(
    r.decisions.map((d) => [d.id, { ...d, policyDigest: digestCommitArbitrationPolicy(d.policy) }]),
  );
  if (
    defs.size !== r.decisions.length ||
    r.decisions.some(
      (d) =>
        !id(d.id) || d.policy.modelDigest !== r.modelDigest || d.policy.tickUnit !== r.tickUnit,
    )
  )
    throw new RangeError('Decision policy identity, model or unit mismatch');
  const frozenPolicies = [...defs.values()]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((d) => ({ id: d.id, policyDigest: d.policyDigest }));
  const policyDigest = createHash('sha256')
    .update(JSON.stringify({ workloadId: r.workloadId, policies: frozenPolicies }))
    .digest('hex');
  const digest = createHash('sha256').update(
    JSON.stringify({ policyDigest, cohortId: r.cohortId, modelDigest: r.modelDigest }),
  );
  const observedIds = new Set<string>();
  let traces = 0,
    events = 0,
    records = 0,
    fast = 0,
    slow = 0,
    lateDisagreements = 0,
    aborted = 0,
    unresolved = 0;
  const executions: CohortExecution[] = [];
  for (const e of r.executions) {
    if (!id(e.id) || observedIds.has(e.id) || e.decisions.length !== defs.size)
      throw new RangeError('Duplicate or incomplete execution trace');
    observedIds.add(e.id);
    const visited = new Set<string>();
    const commits: Array<CohortExecution['commits'][number]> = [];
    for (const d of e.decisions) {
      const def = defs.get(d.decisionId);
      if (!def || visited.has(d.decisionId))
        throw new RangeError('Duplicate or missing decision trace');
      visited.add(d.decisionId);
      const required: unknown = d.required;
      if (required === false) {
        if (d.trace !== null) throw new RangeError('Nonrequired decision cannot carry a trace');
        commits.push({ decisionId: d.decisionId, required: false, timing: null });
        digest.update(JSON.stringify([e.id, d.decisionId, false]));
        continue;
      }
      if (required !== true || !d.trace)
        throw new RangeError('Required decision missing its trace');
      const trace = d.trace;
      if (
        trace.executionId !== e.id ||
        trace.decisionId !== d.decisionId ||
        digestCommitArbitrationPolicy(trace.policy) !== def.policyDigest
      )
        throw new RangeError('Trace execution, decision or frozen-policy identity mismatch');
      events += trace.events.length;
      records += trace.requiredRecords.length;
      if (events > 2_000_000 || records > 2_000_000)
        throw new RangeError('Trace cohort replay work budget exceeded');
      const report = verifyCommitArbitrationTrace(trace);
      if (report.status === 'aborted' && e.result === 'ok')
        throw new RangeError('Aborted required decision cannot yield an ok workload');
      traces++;
      if (report.status === 'aborted') aborted++;
      if (report.status === 'unresolved') unresolved++;
      if (report.selectedPath === 'fast') fast++;
      if (report.selectedPath === 'slow') slow++;
      lateDisagreements += report.postCommitDisagreements;
      commits.push({ decisionId: d.decisionId, required: true, timing: report.timing });
      digest.update(JSON.stringify([e.id, d.decisionId, true, report.traceDigest]));
    }
    executions.push({ id: e.id, result: e.result, commits });
  }
  const { decisions: _, executions: __, ...meta } = r;
  const cohort = evaluateCommitDeadlineCohort({
    ...meta,
    policyDigest,
    decisions: [...defs.values()].map((d) => ({
      id: d.id,
      deadlineTicks: d.policy.deadlineTicks,
      timingOrigin: d.policy.timingOrigin,
      dependentActionEndpoint: d.policy.dependentActionEndpoint,
      conditionalMissAllocation: d.conditionalMissAllocation,
    })),
    executions,
  });
  return {
    cohort,
    traceEvidenceDigest: digest.update(cohort.evidenceDigest).digest('hex'),
    replay: { traces, events, records, fast, slow, lateDisagreements, aborted, unresolved },
    scope: 'replayed-frozen-workload-traces-with-declared-outcome-labels' as const,
  };
}

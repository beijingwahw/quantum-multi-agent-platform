import { createHash } from 'node:crypto';
import { exactProbability, serializeExactProbability } from './exact-probability.js';

type RationalInput = { readonly numerator: number; readonly denominator: number };
type CommitObservation =
  | { readonly decisionId: string; readonly required: false; readonly timing: null }
  | {
      readonly decisionId: string;
      readonly required: true;
      readonly timing: { readonly startTick: number; readonly actionTick: number | null };
    };
export interface CommitDeadlineCohort {
  readonly workloadId: string;
  readonly cohortId: string;
  readonly tickUnit: string;
  /** Bound declared policy/decision cohort to a freeze before evidence collection. */
  readonly policyFrozenEpochMs: number;
  readonly cohortStartEpochMs: number;
  readonly cohortEndEpochMs: number;
  readonly modelDigest: string;
  readonly policyDigest: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly assumption: 'declared-iid-stationary-complete-workloads';
  readonly confidenceFailure: RationalInput;
  readonly workloadFailureBudget: RationalInput;
  readonly logicalFailureAllocation: RationalInput;
  readonly decisions: ReadonlyArray<{
    readonly id: string;
    readonly deadlineTicks: number;
    readonly timingOrigin: string;
    readonly dependentActionEndpoint: string;
    readonly conditionalMissAllocation: RationalInput;
  }>;
  readonly executions: ReadonlyArray<{
    readonly id: string;
    readonly result: 'ok' | 'wrong' | 'discarded';
    readonly commits: readonly CommitObservation[];
  }>;
}
const SCALE = 1_000_000_000n;
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
function rational(r: RationalInput) {
  if (
    !safe(r.numerator) ||
    !safe(r.denominator) ||
    r.denominator === 0 ||
    r.numerator > r.denominator
  )
    throw new RangeError('Invalid commit-point probability allocation');
  return exactProbability(BigInt(r.numerator), BigInt(r.denominator), 128);
}
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;
function sqrtUp(n: bigint) {
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x * x === n ? x : x + 1n;
}
/** arXiv:2612.40529v1 S5 A/B, equations S9/S10.
 * A missing required result is a miss, not a removed data point.
 * Conditional per-decision and whole-workload error endpoints are different.
 * Under declared iid complete workloads, a rational simultaneous one-sided
 * Hoeffding family bound needs no independence between decisions within a run.
 */
export function evaluateCommitDeadlineCohort(r: CommitDeadlineCohort) {
  const assumption: unknown = r.assumption;
  if (
    ![r.workloadId, r.cohortId, r.tickUnit, r.modelDigest, r.policyDigest].every(id) ||
    ![r.policyFrozenEpochMs, r.cohortStartEpochMs, r.cohortEndEpochMs].every(safe) ||
    r.policyFrozenEpochMs >= r.cohortStartEpochMs ||
    r.cohortStartEpochMs > r.cohortEndEpochMs ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    assumption !== 'declared-iid-stationary-complete-workloads' ||
    r.decisions.length < 1 ||
    r.decisions.length > 1024 ||
    r.executions.length < 1 ||
    r.executions.length * r.decisions.length > 2_000_000
  )
    throw new RangeError('Invalid bounded commit-point cohort');
  const alpha = rational(r.confidenceFailure),
    budget = rational(r.workloadFailureBudget);
  if (alpha.p === 0n || alpha.p === alpha.q)
    throw new RangeError('Confidence failure must be strictly between zero and one');
  const logicalAllocation = rational(r.logicalFailureAllocation);
  const defs = new Map(
    r.decisions.map((d, i) => [
      d.id,
      { ...d, index: i, allocation: rational(d.conditionalMissAllocation) },
    ]),
  );
  if (
    defs.size !== r.decisions.length ||
    r.decisions.some(
      (d) =>
        !id(d.id) ||
        !safe(d.deadlineTicks) ||
        !id(d.timingOrigin) ||
        !id(d.dependentActionEndpoint),
    )
  )
    throw new RangeError('Invalid or duplicate decision');
  const required = new Array<number>(defs.size).fill(0),
    misses = new Array<number>(defs.size).fill(0);
  const seen = new Set<string>();
  let logicalOnTimeFailures = 0,
    runsWithMiss = 0,
    observedCombinedFailures = 0;
  for (const run of r.executions) {
    if (
      !id(run.id) ||
      seen.has(run.id) ||
      !['ok', 'wrong', 'discarded'].includes(run.result) ||
      run.commits.length !== defs.size
    )
      throw new RangeError('Invalid or incomplete workload execution');
    seen.add(run.id);
    const listed = new Set<string>();
    let anyMiss = false;
    for (const c of run.commits) {
      const d = defs.get(c.decisionId);
      if (!d || listed.has(c.decisionId))
        throw new RangeError('Missing or duplicate commit observation');
      listed.add(c.decisionId);
      const requiredFlag: unknown = c.required;
      if (requiredFlag === false) {
        if (c.timing !== null) throw new RangeError('Nonrequired commit cannot carry latency');
      } else if (requiredFlag === true) {
        if (!c.timing || !safe(c.timing.startTick))
          throw new RangeError('Required commit must identify timing origin');
        const end = c.timing.actionTick;
        if (end !== null && (!safe(end) || end < c.timing.startTick))
          throw new RangeError('Noncausal commit timing');
        required[d.index]!++;
        if (end === null || end - c.timing.startTick > d.deadlineTicks) {
          misses[d.index]!++;
          anyMiss = true;
        }
      } else throw new RangeError('Commit requirement must be boolean');
    }
    if (anyMiss) runsWithMiss++;
    if (!anyMiss && run.result !== 'ok') logicalOnTimeFailures++;
    if (anyMiss || run.result !== 'ok') observedCombinedFailures++;
  }
  const family = BigInt(defs.size + 2);
  let k = 0;
  while (family * alpha.q > alpha.p * (1n << BigInt(k))) k++;
  function upper(n: number, count: number) {
    if (n === 0) return SCALE;
    const N = BigInt(n);
    // ln 2 < 0.7; epsilon² >= 7k/(20N) gives exp(-2N eps²) <= 2^-k.
    const radius = sqrtUp(ceil(7n * BigInt(k) * SCALE * SCALE, 20n * N));
    const u = ceil(BigInt(count) * SCALE, N) + radius;
    return u > SCALE ? SCALE : u;
  }
  const allocationPass = (bound: bigint, a: ReturnType<typeof rational>) =>
    bound * a.q <= a.p * SCALE;
  const asFraction = (u: bigint) => serializeExactProbability(exactProbability(u, SCALE, 128));
  const decisionReports = [...defs.values()].map((d) => {
    const n = required[d.index]!,
      count = misses[d.index]!,
      u = upper(n, count);
    return {
      id: d.id,
      timingOrigin: d.timingOrigin,
      dependentActionEndpoint: d.dependentActionEndpoint,
      deadlineTicks: d.deadlineTicks,
      required: n,
      misses: count,
      conditionalMissUpper: asFraction(u),
      observed: n > 0,
      withinAllocation: n > 0 && allocationPass(u, d.allocation),
    };
  });
  const logicalBound = upper(r.executions.length, logicalOnTimeFailures);
  const combinedBound = upper(r.executions.length, observedCombinedFailures);
  // Directed-grid upper sum of *predeclared* allocations is conservative.
  const allocationSum =
    ceil(logicalAllocation.p * SCALE, logicalAllocation.q) +
    [...defs.values()].reduce((sum, d) => sum + ceil(d.allocation.p * SCALE, d.allocation.q), 0n);
  const unionBudgetPass = allocationPass(allocationSum, budget);
  const pass =
    unionBudgetPass &&
    allocationPass(logicalBound, logicalAllocation) &&
    decisionReports.every((v) => v.withinAllocation);
  return {
    status: pass ? ('within-declared-confidence-budget' as const) : ('not-certified' as const),
    evidenceDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    evidenceOrigin: r.evidenceOrigin,
    tickUnit: r.tickUnit,
    workloadId: r.workloadId,
    cohortId: r.cohortId,
    policyDigest: r.policyDigest,
    modelDigest: r.modelDigest,
    executions: r.executions.length,
    decisionReports,
    runsWithMiss,
    logicalOnTimeFailures,
    logicalOnTimeFailureUpper: asFraction(logicalBound),
    observedCombinedFailures,
    directCombinedUpper: asFraction(combinedBound),
    directCombinedWithinBudget: allocationPass(combinedBound, budget),
    unionAllocationWithinBudget: unionBudgetPass,
    simultaneousFailureUpper: serializeExactProbability(
      exactProbability(family, 1n << BigInt(k), 128),
    ),
    scope: 'model-and-cohort-conditional-not-throughput-or-hardware-proof' as const,
  };
}

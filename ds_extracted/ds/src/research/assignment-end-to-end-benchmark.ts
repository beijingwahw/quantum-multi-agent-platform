import { createHash } from 'node:crypto';
import {
  assignmentObjectiveDigest,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import {
  exactQpuWelfareModel,
  snapshotAssignmentProblem,
} from '../core/qpu/exact-assignment-welfare.js';
import { evaluatePairedDecoderBinaryInference } from './paired-decoder-binary-inference.js';
type Phase =
  | 'preprocess'
  | 'compile'
  | 'submission'
  | 'queue'
  | 'device-preparation'
  | 'qpu-execution'
  | 'quantum-simulation'
  | 'classical-solver'
  | 'return'
  | 'postprocess'
  | 'idle';
interface Attempt {
  readonly trialId: string;
  readonly outcome: 'completed' | 'timeout' | 'failed';
  readonly startTick: number;
  readonly endTick: number;
  readonly phases: ReadonlyArray<{
    readonly phase: Phase;
    readonly startTick: number;
    readonly endTick: number;
  }>;
  readonly assignment: readonly number[] | null;
  readonly qpuExecutions: number;
  readonly simulatorExecutions?: number;
  readonly cpuWorkers: number;
  readonly gpuWorkers: number;
}
interface Arm {
  readonly id: string;
  readonly family: 'quantum-hybrid' | 'classical';
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly timingScope: 'full-user-elapsed' | 'solver-service-only';
  readonly scopePolicyId: string;
  readonly excludedPhases: readonly Phase[];
  readonly attempts: readonly Attempt[];
}
export interface AssignmentEndToEndBenchmarkRequest {
  readonly contextId: string;
  readonly problem: AssignmentProblem;
  readonly problemDigest: string;
  readonly frozenTargetId: string;
  /** Hard welfare in exact binary64 units; not a claim of proven optimum. */
  readonly targetWelfareUnits: string;
  readonly targetFrozenEpochMs: number;
  readonly evaluationStartEpochMs: number;
  readonly tickUnit: string;
  readonly budgetTicks: number;
  readonly quantum: Arm;
  readonly classical: Arm;
  readonly confidence: number;
  readonly maxExactDiscordant: number;
  readonly assumption: 'declared-iid-matched-trials' | 'descriptive-matched-trials';
  readonly maxWork: number;
}
const phases = [
  'preprocess',
  'compile',
  'submission',
  'queue',
  'device-preparation',
  'qpu-execution',
  'quantum-simulation',
  'classical-solver',
  'return',
  'postprocess',
  'idle',
] as const;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
/** Same hard objective and independently frozen target, complete elapsed
 * interval union rather than sum of overlapping phase durations. Inspired by
 * arXiv:2603.13607 HSQC benchmark scope distinctions, but never conflates
 * service-only times or a best-of-evaluation target with full-user evidence. */
export function evaluateAssignmentEndToEndBenchmark(input: AssignmentEndToEndBenchmarkRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption,
    p = snapshotAssignmentProblem(r.problem),
    digest = assignmentObjectiveDigest(p, 'hardware-qubo');
  // AssignmentProblem includes Map, so structured clone preserves the objective.
  if (
    ![r.contextId, r.frozenTargetId, r.tickUnit].every(id) ||
    r.problemDigest !== digest ||
    typeof r.targetWelfareUnits !== 'string' ||
    !/^(0|-?[1-9][0-9]{0,4095})$/.test(r.targetWelfareUnits) ||
    !nonneg(r.targetFrozenEpochMs) ||
    !nonneg(r.evaluationStartEpochMs) ||
    r.targetFrozenEpochMs >= r.evaluationStartEpochMs ||
    !pos(r.budgetTicks) ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    (assumption !== 'declared-iid-matched-trials' && assumption !== 'descriptive-matched-trials') ||
    r.quantum.family !== 'quantum-hybrid' ||
    r.classical.family !== 'classical' ||
    r.quantum.evidenceOrigin !== r.classical.evidenceOrigin ||
    r.quantum.timingScope !== r.classical.timingScope ||
    r.quantum.scopePolicyId !== r.classical.scopePolicyId ||
    r.quantum.id === r.classical.id
  )
    throw new RangeError('Invalid matched end-to-end benchmark context');
  const target = BigInt(r.targetWelfareUnits);
  let work = 0;
  function charge(n: number) {
    work += n;
    if (work > r.maxWork) throw new RangeError('End-to-end benchmark work budget exhausted');
  }
  charge(p.taskIds.length * p.agentIds.length + p.couplings.size);
  const exact = exactQpuWelfareModel(p);
  function arm(a: Arm) {
    if (
      !id(a.id) ||
      !id(a.scopePolicyId) ||
      !['measured', 'simulated', 'synthetic'].includes(a.evidenceOrigin) ||
      !['full-user-elapsed', 'solver-service-only'].includes(a.timingScope) ||
      !arr(a.excludedPhases) ||
      new Set(a.excludedPhases).size !== a.excludedPhases.length ||
      a.excludedPhases.some((x) => !phases.includes(x)) ||
      (a.timingScope === 'full-user-elapsed' && a.excludedPhases.length !== 0) ||
      !arr(a.attempts) ||
      a.attempts.length < 1 ||
      a.attempts.length > 100000
    )
      throw new RangeError('Invalid benchmark arm scope or population');
    const seen = new Set<string>();
    const attempts = a.attempts.map((t) => {
      const simulators = t.simulatorExecutions ?? 0,
        simulated = a.family === 'quantum-hybrid' && a.evidenceOrigin === 'simulated';
      if (
        !id(t.trialId) ||
        seen.has(t.trialId) ||
        !nonneg(t.startTick) ||
        !nonneg(t.endTick) ||
        t.endTick <= t.startTick ||
        !arr(t.phases) ||
        t.phases.length < 1 ||
        t.phases.length > 4096 ||
        ![t.qpuExecutions, simulators, t.cpuWorkers, t.gpuWorkers].every(nonneg) ||
        (a.family === 'classical' && (t.qpuExecutions !== 0 || simulators !== 0)) ||
        (simulated && t.qpuExecutions !== 0) ||
        (!simulated && simulators !== 0) ||
        !['completed', 'timeout', 'failed'].includes(t.outcome) ||
        (a.family === 'quantum-hybrid' &&
          (simulated ? simulators : t.qpuExecutions) === 0 &&
          (t.outcome === 'completed' || t.assignment !== null))
      )
        throw new RangeError('Invalid benchmark trial identity, interval or resources');
      seen.add(t.trialId);
      charge(
        t.phases.length * (1 + Math.ceil(Math.log2(t.phases.length))) +
          p.taskIds.length +
          p.couplings.size +
          1,
      );
      const sorted = [...t.phases].sort(
        (x, y) => x.startTick - y.startTick || x.endTick - y.endTick,
      );
      let end = t.startTick,
        phaseTicks = 0n;
      const phaseDurations = new Map<Phase, bigint>();
      const observed = new Set<Phase>();
      for (const x of sorted) {
        if (
          !phases.includes(x.phase) ||
          a.excludedPhases.includes(x.phase) ||
          !nonneg(x.startTick) ||
          !nonneg(x.endTick) ||
          x.startTick < t.startTick ||
          x.endTick > t.endTick ||
          x.endTick <= x.startTick ||
          x.startTick > end
        )
          throw new RangeError(
            'Benchmark elapsed trace contains unaccounted time or invalid phase',
          );
        observed.add(x.phase);
        end = Math.max(end, x.endTick);
        const phaseDuration = BigInt(x.endTick - x.startTick);
        phaseTicks += phaseDuration;
        phaseDurations.set(x.phase, (phaseDurations.get(x.phase) ?? 0n) + phaseDuration);
      }
      const executed = observed.has(
        a.family === 'quantum-hybrid'
          ? simulated
            ? 'quantum-simulation'
            : 'qpu-execution'
          : 'classical-solver',
      );
      if (
        end !== t.endTick ||
        (a.family === 'quantum-hybrid' &&
          executed !== (simulated ? simulators : t.qpuExecutions) > 0) ||
        (simulated && observed.has('qpu-execution')) ||
        (!simulated && observed.has('quantum-simulation')) ||
        (a.family === 'classical' && observed.has('qpu-execution')) ||
        (t.outcome === 'completed' && !executed) ||
        (!executed && t.assignment !== null)
      )
        throw new RangeError('Incomplete benchmark elapsed or execution phase');
      if (
        a.timingScope === 'full-user-elapsed' &&
        a.family === 'quantum-hybrid' &&
        t.outcome === 'completed' &&
        (!observed.has('preprocess') || !observed.has('postprocess'))
      )
        throw new RangeError('Full hybrid benchmark requires pre- and postprocessing evidence');
      const feasible =
        t.assignment !== null &&
        arr(t.assignment) &&
        isValidAssignment(p, Array.from(t.assignment));
      const welfare = feasible ? exact.score(t.assignment) : null,
        duration = t.endTick - t.startTick,
        onBudget = duration <= r.budgetTicks,
        hit = t.outcome !== 'failed' && onBudget && welfare !== null && welfare >= target;
      return {
        trialId: t.trialId,
        outcome: t.outcome,
        durationTicks: duration,
        phaseTickSum: phaseTicks.toString(),
        chargedPhaseTicks: [...phaseDurations].map(([phase, ticks]) => ({
          phase,
          ticks: ticks.toString(),
        })),
        onBudget,
        feasible,
        welfareUnits: welfare?.toString() ?? null,
        hit,
        qpuExecutions: t.qpuExecutions,
        simulatorExecutions: simulators,
        cpuWorkers: t.cpuWorkers,
        gpuWorkers: t.gpuWorkers,
      };
    });
    return { id: a.id, attempts, excludedPhases: a.excludedPhases };
  }
  if (
    r.quantum.excludedPhases.length !== r.classical.excludedPhases.length ||
    r.quantum.excludedPhases.some((x) => !r.classical.excludedPhases.includes(x))
  )
    throw new RangeError('Unmatched benchmark phase exclusion policy');
  const q = arm(r.quantum),
    c = arm(r.classical),
    byId = new Map(c.attempts.map((x) => [x.trialId, x]));
  if (q.attempts.length !== c.attempts.length || q.attempts.some((x) => !byId.has(x.trialId)))
    throw new RangeError('Benchmark paired trials must match exactly');
  let both = 0,
    neither = 0,
    quantumOnly = 0,
    classicalOnly = 0;
  for (const a of q.attempts) {
    const b = byId.get(a.trialId)!;
    if (a.hit && b.hit) both++;
    else if (a.hit) quantumOnly++;
    else if (b.hit) classicalOnly++;
    else neither++;
  }
  const total = both + neither + quantumOnly + classicalOnly;
  const statistics =
    assumption === 'declared-iid-matched-trials'
      ? {
          ...evaluatePairedDecoderBinaryInference({
            bothCorrect: both,
            neitherCorrect: neither,
            candidateOnlyCorrect: quantumOnly,
            baselineOnlyCorrect: classicalOnly,
            confidence: r.confidence,
            maxExactDiscordant: r.maxExactDiscordant,
          }),
          inferenceStatus: 'declared-iid' as const,
        }
      : {
          totalShots: total,
          candidateSuccess: (both + quantumOnly) / total,
          baselineSuccess: (both + classicalOnly) / total,
          pairedSuccessDifference: (quantumOnly - classicalOnly) / total,
          exactPairedSuccessDifference: {
            numerator: String(quantumOnly - classicalOnly),
            denominator: String(total),
          },
          exactMcNemarP: null,
          simultaneousDeclaredIidDifferenceInterval: null,
          mcnemarStatus: 'descriptive-no-inference' as const,
          inferenceStatus: 'descriptive-no-inference' as const,
        };
  const full = r.quantum.timingScope === 'full-user-elapsed';
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ ...r, problem: undefined, problemDigest: digest }))
      .digest('hex'),
    problemDigest: digest,
    frozenTargetId: r.frozenTargetId,
    targetWelfareUnits: r.targetWelfareUnits,
    quantum: q,
    classical: c,
    statistics,
    work,
    fullUserElapsedComparable: full,
    scope: full
      ? ('matched-full-user-elapsed-target-success' as const)
      : ('matched-solver-service-only-target-success' as const),
    quantumAdvantageClaimAllowed: false as const,
  };
}

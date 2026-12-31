/** Resource-aware communication scheduling under exact Pauli commutations only. */
import {
  normalizePhaseOperations,
  canCommuteNormalizedPhaseOperations,
  verifyPhaseRewrite,
  type PhaseOperation,
  type PhaseRewrite,
  type PhaseRewriteStep,
} from './exact-phase-rewrite.js';
import {
  scheduleEventDrivenOperations,
  evaluateEventScheduleGap,
  type EventScheduleGapEvidence,
  type EventDrivenOperation,
  type EventDrivenSchedule,
} from './event-driven-scheduling.js';

export interface PhaseCommunicationTiming {
  readonly id: string;
  readonly durationCycles: number;
  /** Explicit communication classification in this timing model. Rotation arity >=2 is the default. */
  readonly communication?: boolean;
}
export interface PhaseCommunicationRequest {
  readonly physicalQubits: number;
  readonly operations: readonly PhaseOperation[];
  readonly timings: readonly PhaseCommunicationTiming[];
  readonly maxCommutationChecks: number;
}
export interface PhaseCommunicationSchedule {
  readonly timeline: EventDrivenSchedule;
  /** Makespan-only proof/gap for this schedule's own declared precedence graph. */
  readonly makespanEvidence: EventScheduleGapEvidence;
  readonly permutation: PhaseRewrite;
  /** Union of active intervals of operations declared to be communication events. */
  readonly communicationActiveCycles: number;
  readonly communicationStartStages: number;
}
export interface PhaseCommunicationPlan {
  readonly baseline: PhaseCommunicationSchedule;
  readonly candidate: PhaseCommunicationSchedule;
  readonly selected: 'baseline' | 'candidate';
  readonly commutationChecks: number;
  readonly budgetConservativePairs: number;
  readonly relaxedOverlappingPrecedencePairs: number;
}

function communicationMetrics(
  schedule: EventDrivenSchedule,
  communicationIds: ReadonlySet<string>,
): { communicationActiveCycles: number; communicationStartStages: number } {
  const intervals = schedule.scheduled
    .filter((entry) => communicationIds.has(entry.id))
    .sort((a, b) => a.startCycle - b.startCycle || a.endCycle - b.endCycle);
  let active = 0,
    until = 0;
  for (const entry of intervals) {
    active += Math.max(0, entry.endCycle - Math.max(until, entry.startCycle));
    until = Math.max(until, entry.endCycle);
  }
  return {
    communicationActiveCycles: active,
    communicationStartStages: new Set(intervals.map((e) => e.startCycle)).size,
  };
}
function verifiedPermutation(
  original: readonly PhaseOperation[],
  schedule: EventDrivenSchedule,
): PhaseRewrite {
  const working = [...original];
  const steps: PhaseRewriteStep[] = [];
  for (const [index, entry] of schedule.scheduled.entries()) {
    let at = working.findIndex((op) => op.id === entry.id);
    if (at < index)
      throw new Error('Phase schedule permutation is missing or duplicates an operation');
    while (at > index) {
      const left = working[at - 1]!,
        right = working[at]!;
      steps.push({ rule: 'commute', leftId: left.id, rightId: right.id });
      working[at - 1] = right;
      working[at] = left;
      at--;
    }
  }
  const rewrite = { operations: working, steps };
  if (schedule.scheduled.length !== original.length || !verifyPhaseRewrite(original, rewrite).valid)
    throw new Error('Phase schedule failed independent adjacent-commutation replay');
  return rewrite;
}

/** A bounded cross-layer proposal, not a neutral-atom backend or optimality proof.
 * Baseline preserves input order on every shared qubit. Candidate relaxes only
 * overlapping precedences with an exact commuting-generator witness; a global
 * opaque barrier is reserved on every qubit and cannot move across any operation.
 * Both use the same declared durations, exclusive qubit resources and list scheduler;
 * an independently replayable order certificate is required before comparison.
 */
export function planPhaseCommunicationSchedule(
  request: PhaseCommunicationRequest,
): PhaseCommunicationPlan {
  const n = request.physicalQubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 1024 ||
    request.operations.length > 256 ||
    !Number.isSafeInteger(request.maxCommutationChecks) ||
    request.maxCommutationChecks < 0 ||
    request.maxCommutationChecks > 32640
  )
    throw new RangeError('Invalid bounded phase communication scheduling dimensions or budget');
  const operations = normalizePhaseOperations(request.operations);
  const timings = new Map<string, PhaseCommunicationTiming>();
  for (const timing of request.timings) {
    if (
      typeof timing.id !== 'string' ||
      !timing.id.trim() ||
      timings.has(timing.id) ||
      !Number.isSafeInteger(timing.durationCycles) ||
      timing.durationCycles <= 0 ||
      (timing.communication !== undefined && typeof timing.communication !== 'boolean')
    )
      throw new RangeError('Invalid or duplicate phase timing');
    timings.set(timing.id, timing);
  }
  if (timings.size !== operations.length)
    throw new RangeError('Timing identities must match every phase operation');
  const commIds = new Set<string>();
  const resources = operations.map((op) => {
    const timing = timings.get(op.id);
    if (!timing) throw new RangeError('Timing identities must match every phase operation');
    const qubits =
      op.kind === 'opaque'
        ? Array.from({ length: n }, (_, q) => q)
        : [...op.support.map((term) => term.qubit), ...(op.control === null ? [] : [op.control])];
    if (qubits.some((q) => q >= n))
      throw new RangeError('Phase operation qubit outside the declared resource bound');
    if (timing.communication ?? (op.kind === 'rotation' && qubits.length >= 2)) commIds.add(op.id);
    return new Set(qubits.map((q) => `q:${q}`));
  });
  const baselineDeps = operations.map(() => [] as string[]),
    candidateDeps = operations.map(() => [] as string[]);
  let checks = 0,
    conservative = 0,
    relaxed = 0;
  for (let i = 0; i < operations.length; i++)
    for (let j = i + 1; j < operations.length; j++) {
      const a = operations[i]!,
        b = operations[j]!;
      const overlap = [...resources[i]!].some((resource) => resources[j]!.has(resource));
      if (!overlap) continue;
      baselineDeps[j]!.push(a.id);
      if (a.kind === 'opaque' || b.kind === 'opaque') {
        candidateDeps[j]!.push(a.id);
        continue;
      }
      if (checks === request.maxCommutationChecks) {
        conservative++;
        candidateDeps[j]!.push(a.id);
        continue;
      }
      checks++;
      if (canCommuteNormalizedPhaseOperations(a, b)) relaxed++;
      else candidateDeps[j]!.push(a.id);
    }
  function schedule(deps: readonly string[][]): PhaseCommunicationSchedule {
    const events: EventDrivenOperation[] = operations.map((op, i) => ({
      id: op.id,
      durationCycles: timings.get(op.id)!.durationCycles,
      resources: [...resources[i]!],
      dependencies: deps[i]!,
      priority: commIds.has(op.id) ? 1 : 0,
    }));
    const timeline = scheduleEventDrivenOperations(events);
    const makespanEvidence = evaluateEventScheduleGap(events, timeline);
    return {
      timeline,
      makespanEvidence,
      permutation: verifiedPermutation(operations, timeline),
      ...communicationMetrics(timeline, commIds),
    };
  }
  const baseline = schedule(baselineDeps),
    candidate = schedule(candidateDeps);
  const improved =
    candidate.communicationActiveCycles < baseline.communicationActiveCycles ||
    (candidate.communicationActiveCycles === baseline.communicationActiveCycles &&
      (candidate.timeline.makespanCycles < baseline.timeline.makespanCycles ||
        (candidate.timeline.makespanCycles === baseline.timeline.makespanCycles &&
          candidate.communicationStartStages < baseline.communicationStartStages)));
  return {
    baseline,
    candidate,
    selected: improved ? 'candidate' : 'baseline',
    commutationChecks: checks,
    budgetConservativePairs: conservative,
    relaxedOverlappingPrecedencePairs: relaxed,
  };
}

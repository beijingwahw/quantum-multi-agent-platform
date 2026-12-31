import {
  scheduleEventDrivenOperations,
  evaluateEventScheduleGap,
  verifyEventDrivenSchedule,
  type EventDrivenOperation,
  type EventDrivenSchedule,
} from './event-driven-scheduling.js';
export interface ExactEventSchedulingRequest {
  readonly operations: readonly EventDrivenOperation[];
  readonly maxNodes: number;
}
export interface ExactEventSchedulingReport {
  readonly problemDigest: string;
  readonly status: 'proven-optimal' | 'budget-exhausted';
  readonly schedule: EventDrivenSchedule;
  readonly initialGreedyMakespan: number;
  readonly lowerBoundCycles: string;
  readonly exploredNodes: number;
  readonly prunedNodes: number;
  readonly absoluteGapCycles: string;
}
/** Bounded independent classical branch-and-bound reference over serial
 * extensions of the precedence DAG. A feasible arbitrary schedule defines an
 * order of nondecreasing start times; placing jobs in this order at their
 * earliest resource/dependency-feasible times cannot delay any job. Thus some
 * extension achieves a makespan no larger than any optimum. Search all
 * extensions or prune by the existing incumbent, current completion and
 * resource release plus all remaining exclusive work. Budget exhaustion is
 * explicitly not an optimality proof. This is not a replacement for CP-SAT/MILP
 * at realistic scale or a claim of quantum advantage. */
export function solveExactEventSchedule(
  request: ExactEventSchedulingRequest,
): ExactEventSchedulingReport {
  const { operations, maxNodes } = request;
  if (
    operations.length > 12 ||
    operations.some((op) => op.resources.length > 64) ||
    !Number.isSafeInteger(maxNodes) ||
    maxNodes < 1 ||
    maxNodes > 100000
  )
    throw new RangeError('Invalid exact event search dimensions or node budget');
  const greedy = scheduleEventDrivenOperations(operations);
  const baseline = evaluateEventScheduleGap(operations, greedy);
  let incumbent = greedy,
    exploredNodes = 0,
    prunedNodes = 0,
    exhausted = false;
  const staticLower = BigInt(baseline.lowerBoundCycles);
  const isExhausted = () => exhausted;
  function search(
    done: ReadonlyMap<string, number>,
    free: ReadonlyMap<string, number>,
    schedule: EventDrivenSchedule,
  ): void {
    if (isExhausted() || BigInt(incumbent.makespanCycles) === staticLower) return;
    if (exploredNodes === maxNodes) {
      exhausted = true;
      return;
    }
    exploredNodes++;
    if (schedule.makespanCycles >= incumbent.makespanCycles) {
      prunedNodes++;
      return;
    }
    if (done.size === operations.length) {
      incumbent = schedule;
      return;
    }
    const remaining = operations.filter((op) => !done.has(op.id));
    const workload = new Map<string, bigint>();
    for (const op of remaining)
      for (const resource of op.resources)
        workload.set(resource, (workload.get(resource) ?? 0n) + BigInt(op.durationCycles));
    if (
      [...workload].some(
        ([res, load]) => BigInt(free.get(res) ?? 0) + load >= BigInt(incumbent.makespanCycles),
      )
    ) {
      prunedNodes++;
      return;
    }
    const ready = remaining
      .filter((op) => (op.dependencies ?? []).every((dep) => done.has(dep)))
      .map((op) => ({
        op,
        start: Math.max(
          0,
          ...(op.dependencies ?? []).map((dep) => done.get(dep)!),
          ...op.resources.map((res) => free.get(res) ?? 0),
        ),
      }))
      .sort(
        (a, b) =>
          a.start - b.start ||
          (b.op.priority ?? 0) - (a.op.priority ?? 0) ||
          operations.indexOf(a.op) - operations.indexOf(b.op),
      );
    for (const { op, start } of ready) {
      const endBig = BigInt(start) + BigInt(op.durationCycles);
      if (endBig >= BigInt(incumbent.makespanCycles)) {
        prunedNodes++;
        continue;
      }
      const end = Number(endBig),
        nextDone = new Map(done),
        nextFree = new Map(free);
      nextDone.set(op.id, end);
      for (const res of op.resources) nextFree.set(res, end);
      search(nextDone, nextFree, {
        makespanCycles: Math.max(schedule.makespanCycles, end),
        scheduled: [
          ...schedule.scheduled,
          { id: op.id, startCycle: start, endCycle: end, resources: [...op.resources] },
        ],
      });
      if (isExhausted() || BigInt(incumbent.makespanCycles) === staticLower) break;
    }
  }
  if (baseline.status !== 'proven-optimal')
    search(new Map(), new Map(), { makespanCycles: 0, scheduled: [] });
  if (!verifyEventDrivenSchedule(operations, incumbent).valid)
    throw new Error('Exact event search incumbent verification failed');
  const status = isExhausted() ? 'budget-exhausted' : 'proven-optimal';
  const lower = status === 'proven-optimal' ? BigInt(incumbent.makespanCycles) : staticLower;
  return {
    status,
    problemDigest: baseline.problemDigest,
    schedule: incumbent,
    initialGreedyMakespan: greedy.makespanCycles,
    lowerBoundCycles: lower.toString(),
    exploredNodes,
    prunedNodes,
    absoluteGapCycles: (BigInt(incumbent.makespanCycles) - lower).toString(),
  };
}

/** Resource-aware discrete-event list scheduling for FTQC compiler evidence. */
import { createHash } from 'node:crypto';

export interface EventDrivenOperation {
  readonly id: string;
  readonly durationCycles: number;
  readonly resources: readonly string[];
  readonly dependencies?: readonly string[];
  /** Higher values win ties among operations with the same ready time. */
  readonly priority?: number;
}

export interface EventDrivenScheduledOperation {
  readonly id: string;
  readonly startCycle: number;
  readonly endCycle: number;
  readonly resources: readonly string[];
}

export interface EventDrivenSchedule {
  readonly makespanCycles: number;
  readonly scheduled: readonly EventDrivenScheduledOperation[];
}

function requireSafePositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a safe positive integer`);
  }
}

function validateOperations(
  operations: readonly EventDrivenOperation[],
): Map<string, EventDrivenOperation> {
  const byId = new Map<string, EventDrivenOperation>();
  for (const operation of operations) {
    if (typeof operation.id !== 'string' || !operation.id.trim() || byId.has(operation.id))
      throw new RangeError('Event-driven operations require unique nonempty ids');
    requireSafePositiveInteger(operation.durationCycles, `durationCycles for ${operation.id}`);
    if (operation.priority !== undefined && !Number.isSafeInteger(operation.priority))
      throw new RangeError(`priority for ${operation.id} must be a safe integer`);
    if (
      operation.resources.length === 0 ||
      new Set(operation.resources).size !== operation.resources.length ||
      Array.from(operation.resources).some(
        (resource) => typeof resource !== 'string' || !resource.trim(),
      )
    )
      throw new RangeError(
        `Event-driven operation ${operation.id} requires unique nonempty resources`,
      );
    const deps = operation.dependencies ?? [];
    if (
      new Set(deps).size !== deps.length ||
      Array.from(deps).some((dependency) => typeof dependency !== 'string' || !dependency.trim())
    )
      throw new RangeError(
        `Event-driven operation ${operation.id} requires unique nonempty dependencies`,
      );
    byId.set(operation.id, operation);
  }
  for (const operation of operations)
    if ((operation.dependencies ?? []).some((dependency) => !byId.has(dependency)))
      throw new RangeError(`Unknown dependency for ${operation.id}`);
  return byId;
}

/**
 * Schedules ready operations at the earliest cycle allowed by dependencies and
 * resource reservations. The result is a reproducible evidence artifact, not
 * an optimality proof for the underlying scheduling problem.
 */
export function scheduleEventDrivenOperations(
  operations: readonly EventDrivenOperation[],
): EventDrivenSchedule {
  validateOperations(operations);
  const order = new Map(operations.map((operation, index) => [operation.id, index]));

  const completion = new Map<string, number>();
  const resourceFreeAt = new Map<string, number>();
  const scheduled: EventDrivenScheduledOperation[] = [];
  while (scheduled.length < operations.length) {
    let selected: { operation: EventDrivenOperation; startCycle: number } | null = null;
    for (const operation of operations) {
      if (completion.has(operation.id)) continue;
      const dependencies = operation.dependencies ?? [];
      if (dependencies.some((dependency) => !completion.has(dependency))) continue;
      const dependencyEnd = dependencies.reduce(
        (max, dependency) => Math.max(max, completion.get(dependency) ?? 0),
        0,
      );
      const resourceEnd = operation.resources.reduce(
        (max, resource) => Math.max(max, resourceFreeAt.get(resource) ?? 0),
        0,
      );
      const startCycle = Math.max(dependencyEnd, resourceEnd);
      if (
        !selected ||
        startCycle < selected.startCycle ||
        (startCycle === selected.startCycle &&
          ((operation.priority ?? 0) > (selected.operation.priority ?? 0) ||
            ((operation.priority ?? 0) === (selected.operation.priority ?? 0) &&
              (order.get(operation.id) ?? 0) < (order.get(selected.operation.id) ?? 0))))
      ) {
        selected = { operation, startCycle };
      }
    }
    if (!selected) throw new RangeError('Event-driven operation dependencies contain a cycle');
    const endCycle = selected.startCycle + selected.operation.durationCycles;
    if (!Number.isSafeInteger(endCycle)) {
      throw new RangeError('Event-driven cycle exceeds safe integer range');
    }
    const entry = {
      id: selected.operation.id,
      startCycle: selected.startCycle,
      endCycle,
      resources: [...selected.operation.resources],
    };
    scheduled.push(entry);
    completion.set(entry.id, endCycle);
    for (const resource of entry.resources) resourceFreeAt.set(resource, endCycle);
  }
  return {
    makespanCycles: scheduled.reduce((max, operation) => Math.max(max, operation.endCycle), 0),
    scheduled,
  };
}

export interface EventDrivenScheduleVerification {
  readonly valid: boolean;
  readonly reason:
    | 'verified-feasible'
    | 'unknown-operation'
    | 'duplicate-operation'
    | 'missing-operation'
    | 'invalid-cycle'
    | 'duration-mismatch'
    | 'resource-mismatch'
    | 'dependency-violation'
    | 'resource-overlap'
    | 'makespan-mismatch';
  readonly operationId?: string;
  readonly otherOperationId?: string;
  readonly resource?: string;
}

/** Verify a supplied schedule independently of the list scheduler. No optimality claim:
 * exact durations, exclusive half-open resource intervals, and all precedence
 * constraints suffice for feasibility in this declared resource model. */
export function verifyEventDrivenSchedule(
  operations: readonly EventDrivenOperation[],
  schedule: EventDrivenSchedule,
): EventDrivenScheduleVerification {
  const expected = validateOperations(operations);
  const actual = new Map<string, EventDrivenScheduledOperation>();
  const perResource = new Map<string, EventDrivenScheduledOperation[]>();
  let makespan = 0;
  for (const entry of schedule.scheduled) {
    const op = expected.get(entry.id);
    if (!op) return { valid: false, reason: 'unknown-operation', operationId: entry.id };
    if (actual.has(entry.id))
      return { valid: false, reason: 'duplicate-operation', operationId: entry.id };
    if (
      !Number.isSafeInteger(entry.startCycle) ||
      entry.startCycle < 0 ||
      !Number.isSafeInteger(entry.endCycle) ||
      entry.endCycle < entry.startCycle
    )
      return { valid: false, reason: 'invalid-cycle', operationId: entry.id };
    if (entry.endCycle - entry.startCycle !== op.durationCycles)
      return { valid: false, reason: 'duration-mismatch', operationId: entry.id };
    if (
      entry.resources.length !== op.resources.length ||
      new Set(entry.resources).size !== entry.resources.length ||
      Array.from(entry.resources).some((resource) => !op.resources.includes(resource))
    )
      return { valid: false, reason: 'resource-mismatch', operationId: entry.id };
    actual.set(entry.id, entry);
    makespan = Math.max(makespan, entry.endCycle);
    for (const resource of entry.resources) {
      const list = perResource.get(resource);
      if (list) list.push(entry);
      else perResource.set(resource, [entry]);
    }
  }
  for (const op of operations)
    if (!actual.has(op.id))
      return { valid: false, reason: 'missing-operation', operationId: op.id };
  for (const op of operations) {
    const entry = actual.get(op.id)!;
    for (const dependency of op.dependencies ?? [])
      if (actual.get(dependency)!.endCycle > entry.startCycle)
        return {
          valid: false,
          reason: 'dependency-violation',
          operationId: op.id,
          otherOperationId: dependency,
        };
  }
  for (const [resource, entries] of perResource) {
    entries.sort((a, b) => a.startCycle - b.startCycle || a.endCycle - b.endCycle);
    for (let i = 1; i < entries.length; i++)
      if (entries[i - 1]!.endCycle > entries[i]!.startCycle)
        return {
          valid: false,
          reason: 'resource-overlap',
          operationId: entries[i]!.id,
          otherOperationId: entries[i - 1]!.id,
          resource,
        };
  }
  if (schedule.makespanCycles !== makespan) return { valid: false, reason: 'makespan-mismatch' };
  return { valid: true, reason: 'verified-feasible' };
}

export interface EventScheduleResourceBound {
  readonly resource: string;
  readonly lowerBoundCycles: string;
  readonly subsetOperationIds: readonly string[];
  readonly earliestStartCycles: string;
  readonly mandatoryWorkCycles: string;
  readonly minimumSuccessorCycles: string;
}
export interface EventScheduleGapEvidence {
  readonly problemDigest: string;
  readonly status: 'proven-optimal' | 'feasible-gap';
  readonly makespanCycles: number;
  readonly precedenceLowerBoundCycles: string;
  readonly criticalPath: readonly string[];
  readonly strongestResourceBound: EventScheduleResourceBound | null;
  readonly lowerBoundCycles: string;
  readonly absoluteGapCycles: string;
  /** Relative to the lower bound, not the unknown optimum. */
  readonly relativeGapToLowerBound: number;
}
/** Independently verify a schedule, then lower-bound every feasible makespan
 * by the longest precedence path and by exclusive-resource workload subsets.
 * If every job in a subset has an earliest start >= h and at least t cycles
 * of successors, their exclusive intervals need >= sum(duration) between
 * h and makespan-t. Thus h+work+t is valid regardless of resource order.
 * Descending head and tail prefixes provide inexpensive valid subsets, not the
 * globally strongest energetic bound. Exact BigInt arithmetic prevents wrap.
 * Equality with the verified makespan proves optimality only in this model. */
export function evaluateEventScheduleGap(
  operations: readonly EventDrivenOperation[],
  schedule: EventDrivenSchedule,
): EventScheduleGapEvidence {
  const verification = verifyEventDrivenSchedule(operations, schedule);
  if (!verification.valid)
    throw new RangeError('Cannot evaluate event schedule gap: ' + verification.reason);
  const byId = validateOperations(operations);
  const successors = new Map<string, string[]>(),
    remaining = new Map<string, number>();
  const head = new Map<string, bigint>(),
    tail = new Map<string, bigint>(),
    parent = new Map<string, string>();
  for (const op of operations) {
    successors.set(op.id, []);
    remaining.set(op.id, op.dependencies?.length ?? 0);
    head.set(op.id, 0n);
    tail.set(op.id, 0n);
  }
  for (const op of operations)
    for (const dep of op.dependencies ?? []) successors.get(dep)!.push(op.id);
  const topo = operations.filter((op) => remaining.get(op.id) === 0).map((op) => op.id);
  let longest = 0n,
    last: string | undefined;
  // Array iteration visits new ready nodes appended by Kahn's algorithm.
  for (const id of topo) {
    const finish = head.get(id)! + BigInt(byId.get(id)!.durationCycles);
    if (finish > longest) {
      longest = finish;
      last = id;
    }
    for (const next of successors.get(id)!) {
      if (finish > head.get(next)!) {
        head.set(next, finish);
        parent.set(next, id);
      }
      const count = remaining.get(next)! - 1;
      remaining.set(next, count);
      if (count === 0) topo.push(next);
    }
  }
  if (topo.length !== operations.length)
    throw new RangeError('Event schedule has cyclic dependencies');
  for (let i = topo.length - 1; i >= 0; i--) {
    const id = topo[i]!;
    let bound = 0n;
    for (const next of successors.get(id)!) {
      const length = BigInt(byId.get(next)!.durationCycles) + tail.get(next)!;
      if (length > bound) bound = length;
    }
    tail.set(id, bound);
  }
  const criticalPath: string[] = [];
  for (let id = last; id !== undefined; id = parent.get(id)) criticalPath.push(id);
  criticalPath.reverse();
  const perResource = new Map<string, EventDrivenOperation[]>();
  for (const op of operations)
    for (const res of op.resources) {
      const list = perResource.get(res);
      if (list) list.push(op);
      else perResource.set(res, [op]);
    }
  let strongestResourceBound: EventScheduleResourceBound | null = null,
    resourceBound = 0n;
  for (const [resource, jobs] of [...perResource].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    for (const [primary, secondary] of [
      [head, tail],
      [tail, head],
    ] as const) {
      const sorted = [...jobs].sort((a, b) => {
        const diff = primary.get(b.id)! - primary.get(a.id)!;
        return diff > 0n ? 1 : diff < 0n ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      let work = 0n,
        minOther: bigint | undefined;
      let bestIndex = -1,
        bestHead = 0n,
        bestTail = 0n,
        bestWork = 0n;
      for (let i = 0; i < sorted.length; i++) {
        const op = sorted[i]!,
          first = primary.get(op.id)!,
          other = secondary.get(op.id)!;
        work += BigInt(op.durationCycles);
        if (minOther === undefined || other < minOther) minOther = other;
        const bound = first + work + minOther;
        if (bound > resourceBound) {
          resourceBound = bound;
          bestIndex = i;
          bestHead = primary === head ? first : minOther;
          bestTail = primary === head ? minOther : first;
          bestWork = work;
        }
      }
      if (bestIndex >= 0)
        strongestResourceBound = {
          resource,
          lowerBoundCycles: resourceBound.toString(),
          subsetOperationIds: sorted
            .slice(0, bestIndex + 1)
            .map((op) => op.id)
            .sort(),
          earliestStartCycles: bestHead.toString(),
          mandatoryWorkCycles: bestWork.toString(),
          minimumSuccessorCycles: bestTail.toString(),
        };
    }
  }
  const lower = longest > resourceBound ? longest : resourceBound,
    makespan = BigInt(schedule.makespanCycles);
  if (lower > makespan) throw new Error('Event scheduling lower-bound invariant violated');
  const gap = makespan - lower;
  return {
    problemDigest: eventScheduleProblemDigest(operations),
    status: gap === 0n ? 'proven-optimal' : 'feasible-gap',
    makespanCycles: schedule.makespanCycles,
    precedenceLowerBoundCycles: longest.toString(),
    criticalPath,
    strongestResourceBound,
    lowerBoundCycles: lower.toString(),
    absoluteGapCycles: gap.toString(),
    relativeGapToLowerBound: lower === 0n ? 0 : Number(gap) / Number(lower),
  };
}

/** Canonical identity shared with the independent SciPy/HiGHS baseline.
 * Priority is a greedy tie-breaker, not a constraint; it is excluded. */
export function eventScheduleProblemDigest(operations: readonly EventDrivenOperation[]): string {
  validateOperations(operations);
  const compareCodePoints = (a: string, b: string) => {
    const aa = Array.from(a),
      bb = Array.from(b);
    for (let i = 0; i < Math.min(aa.length, bb.length); i++) {
      const delta = aa[i]!.codePointAt(0)! - bb[i]!.codePointAt(0)!;
      if (delta !== 0) return delta;
    }
    return aa.length - bb.length;
  };
  const body = {
    model: 'event-exclusive-integer-v1',
    objectiveSense: 'minimize',
    operations: operations
      .map((op) => ({
        dependencies: [...(op.dependencies ?? [])].sort(compareCodePoints),
        durationCycles: op.durationCycles,
        id: op.id,
        resources: [...op.resources].sort(compareCodePoints),
      }))
      .sort((a, b) => compareCodePoints(a.id, b.id)),
  };
  // Match Python's sorted-key ensure_ascii JSON, including supplementary Unicode.
  const ascii = JSON.stringify(body).replace(
    /[\u007f-\uffff]/g,
    (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'),
  );
  return createHash('sha256').update(ascii, 'ascii').digest('hex');
}

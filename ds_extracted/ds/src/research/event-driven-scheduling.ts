/** Resource-aware discrete-event list scheduling for FTQC compiler evidence. */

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

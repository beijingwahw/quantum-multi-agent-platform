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

/**
 * Schedules ready operations at the earliest cycle allowed by dependencies and
 * resource reservations. The result is a reproducible evidence artifact, not
 * an optimality proof for the underlying scheduling problem.
 */
export function scheduleEventDrivenOperations(
  operations: readonly EventDrivenOperation[],
): EventDrivenSchedule {
  const byId = new Map<string, EventDrivenOperation>();
  const order = new Map<string, number>();
  for (const [index, operation] of operations.entries()) {
    if (!operation.id || byId.has(operation.id)) {
      throw new RangeError('Event-driven operations require unique nonempty ids');
    }
    requireSafePositiveInteger(operation.durationCycles, `durationCycles for ${operation.id}`);
    if (operation.priority !== undefined && !Number.isSafeInteger(operation.priority)) {
      throw new RangeError(`priority for ${operation.id} must be a safe integer`);
    }
    if (
      operation.resources.length === 0 ||
      new Set(operation.resources).size !== operation.resources.length ||
      operation.resources.some((resource) => !resource)
    ) {
      throw new RangeError(
        `Event-driven operation ${operation.id} requires unique nonempty resources`,
      );
    }
    byId.set(operation.id, operation);
    order.set(operation.id, index);
  }

  const completion = new Map<string, number>();
  const resourceFreeAt = new Map<string, number>();
  const scheduled: EventDrivenScheduledOperation[] = [];
  while (scheduled.length < operations.length) {
    let selected: { operation: EventDrivenOperation; startCycle: number } | null = null;
    for (const operation of operations) {
      if (completion.has(operation.id)) continue;
      const dependencies = operation.dependencies ?? [];
      if (dependencies.some((dependency) => !byId.has(dependency))) {
        throw new RangeError(`Unknown dependency for ${operation.id}`);
      }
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

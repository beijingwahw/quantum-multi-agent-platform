/** Fixed-resource, integer-time job-shop preprocessing. Each resource has capacity one. */
export interface JobShopOperation {
  readonly id: string;
  readonly resource: string;
  readonly duration: number;
  readonly after?: readonly string[];
}

export interface JobShopStartWindow {
  readonly earliest: number;
  readonly latest: number;
}

export type JobShopWindows =
  | { readonly status: 'infeasible'; readonly lowerBound: number }
  | {
      /** A necessary filter, not a certificate that competing operations fit. */
      readonly status: 'not-ruled-out';
      readonly lowerBound: number;
      readonly windows: ReadonlyMap<string, JobShopStartWindow>;
      readonly timeIndexedVariables: number;
    };

function checkedAdd(a: number, b: number): number {
  const result = a + b;
  if (!Number.isSafeInteger(result))
    throw new RangeError('Job-shop time or count exceeds safe integer range');
  return result;
}

function indexOperations(operations: readonly JobShopOperation[]) {
  const byId = new Map<string, JobShopOperation>();
  for (const operation of operations) {
    if (
      !operation.id ||
      !operation.resource ||
      byId.has(operation.id) ||
      !Number.isSafeInteger(operation.duration) ||
      operation.duration <= 0
    ) {
      throw new RangeError(
        'Each operation needs a unique ID, a resource and a positive integer duration',
      );
    }
    byId.set(operation.id, operation);
  }
  for (const operation of operations) {
    if (operation.after?.some((id) => !byId.has(id))) {
      throw new RangeError(`Unknown predecessor for ${operation.id}`);
    }
  }
  return byId;
}

/** Compute per-operation windows in linear time without allocating time-indexed variables. */
export function propagateJobShopWindows(
  operations: readonly JobShopOperation[],
  horizon: number,
): JobShopWindows {
  if (!Number.isSafeInteger(horizon) || horizon < 0) throw new RangeError('Invalid horizon');
  const byId = indexOperations(operations);
  const indegrees = new Map<string, number>();
  const followers = new Map<string, string[]>();
  const earliest = new Map<string, number>();
  const work = new Map<string, number>();
  const order: string[] = [];
  let lowerBound = 0;

  for (const operation of operations) {
    const parents = new Set(operation.after);
    indegrees.set(operation.id, parents.size);
    earliest.set(operation.id, 0);
    if (parents.size === 0) order.push(operation.id);
    for (const parent of parents) {
      const items = followers.get(parent) ?? [];
      items.push(operation.id);
      followers.set(parent, items);
    }
    const load = checkedAdd(work.get(operation.resource) ?? 0, operation.duration);
    work.set(operation.resource, load);
    lowerBound = Math.max(lowerBound, load);
  }

  // The queue grows as indegrees reach zero, so index iteration is intentional.
  // eslint-disable-next-line @typescript-eslint/prefer-for-of
  for (let i = 0; i < order.length; i += 1) {
    const id = order[i]!;
    const finish = checkedAdd(earliest.get(id)!, byId.get(id)!.duration);
    lowerBound = Math.max(lowerBound, finish);
    for (const next of followers.get(id) ?? []) {
      earliest.set(next, Math.max(earliest.get(next)!, finish));
      const remaining = indegrees.get(next)! - 1;
      indegrees.set(next, remaining);
      if (remaining === 0) order.push(next);
    }
  }
  if (order.length !== operations.length) throw new RangeError('Cyclic operation precedence');
  if (lowerBound > horizon) return { status: 'infeasible', lowerBound };

  const windows = new Map<string, JobShopStartWindow>();
  let timeIndexedVariables = 0;
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const id = order[i]!;
    let latestFinish = horizon;
    for (const next of followers.get(id) ?? []) {
      latestFinish = Math.min(latestFinish, windows.get(next)!.latest);
    }
    const latest = latestFinish - byId.get(id)!.duration;
    const first = earliest.get(id)!;
    windows.set(id, { earliest: first, latest });
    timeIndexedVariables = checkedAdd(timeIndexedVariables, latest - first + 1);
  }
  return { status: 'not-ruled-out', lowerBound, windows, timeIndexedVariables };
}

/** Independently check a complete solver witness; null means it cannot tighten the upper bound. */
export function validateJobShopSchedule(
  operations: readonly JobShopOperation[],
  starts: ReadonlyMap<string, number>,
  horizon: number,
): number | null {
  if (!Number.isSafeInteger(horizon) || horizon < 0) throw new RangeError('Invalid horizon');
  indexOperations(operations);
  if (starts.size !== operations.length) return null;
  const intervals = new Map<string, Array<{ start: number; end: number }>>();
  const endTimes = new Map<string, number>();
  let makespan = 0;

  for (const { id, duration, resource } of operations) {
    const start = starts.get(id);
    if (
      start === undefined ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      start > horizon - duration
    ) {
      return null;
    }
    const end = start + duration;
    endTimes.set(id, end);
    makespan = Math.max(makespan, end);
    const resourceIntervals = intervals.get(resource) ?? [];
    resourceIntervals.push({ start, end });
    intervals.set(resource, resourceIntervals);
  }

  for (const { id, after } of operations) {
    if (after?.some((parent) => endTimes.get(parent)! > starts.get(id)!)) return null;
  }
  for (const resourceIntervals of intervals.values()) {
    resourceIntervals.sort((a, b) => a.start - b.start);
    for (let i = 1; i < resourceIntervals.length; i += 1) {
      if (resourceIntervals[i - 1]!.end > resourceIntervals[i]!.start) return null;
    }
  }
  return makespan;
}

export type JobShopProposal = (
  horizon: number,
  windows: ReadonlyMap<string, JobShopStartWindow>,
) => ReadonlyMap<string, number> | null;

export interface JobShopImprovement {
  readonly starts: ReadonlyMap<string, number>;
  readonly lowerBound: number;
  readonly makespan: number;
  readonly attempts: number;
  readonly stop: 'optimal' | 'budget' | 'no-witness' | 'invalid-witness';
}

/** Try progressively smaller horizons. A solver miss is not an infeasibility proof. */
export function improveJobShopSchedule(
  operations: readonly JobShopOperation[],
  initial: ReadonlyMap<string, number>,
  propose: JobShopProposal,
  maxRounds: number,
): JobShopImprovement {
  if (!Number.isSafeInteger(maxRounds) || maxRounds < 0)
    throw new RangeError('Invalid round limit');
  let starts = new Map(initial);
  const initialMakespan = validateJobShopSchedule(operations, starts, Number.MAX_SAFE_INTEGER);
  if (initialMakespan === null) throw new RangeError('Expected a feasible initial schedule');
  let makespan = initialMakespan;
  const { lowerBound } = propagateJobShopWindows(operations, makespan);
  let attempts = 0;
  const done = (stop: JobShopImprovement['stop']): JobShopImprovement => ({
    starts,
    lowerBound,
    makespan,
    attempts,
    stop,
  });

  while (makespan > lowerBound && attempts < maxRounds) {
    const horizon = makespan - 1;
    const result = propagateJobShopWindows(operations, horizon);
    if (result.status === 'infeasible') return done('optimal');
    attempts += 1;
    const proposal = propose(horizon, result.windows);
    if (proposal === null) return done('no-witness');
    const witness = new Map(proposal);
    const actual = validateJobShopSchedule(operations, witness, horizon);
    if (actual === null) return done('invalid-witness');
    starts = witness;
    makespan = actual;
  }
  return done(makespan === lowerBound ? 'optimal' : 'budget');
}

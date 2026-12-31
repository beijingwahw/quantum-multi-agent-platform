import { SchedulingError } from '../../utils/errors.js';
/** Pure identity/priority view of the already ordered dependency-ready set.
 * It cannot reserve work, change priority or perform hardware dispatch. */
export interface ReadyPlanCandidate<Priority extends string = string> {
  readonly id: string;
  readonly priority: Priority;
}
export interface ReadyTaskPlanIdentity<Priority extends string = string> {
  readonly taskId: string;
  readonly priority: Priority;
  readonly readyTaskIds: readonly string[];
  readonly readyPriorityOrder: ReadonlyArray<{
    taskId: string;
    priority: Priority;
  }>;
  readonly spareConcurrency: number | null;
}
const validateReady = (ready: readonly ReadyPlanCandidate[], spare: number) => {
  if (
    !(spare === Infinity || (Number.isSafeInteger(spare) && spare >= 0)) ||
    new Set(ready.map((x) => x.id)).size !== ready.length ||
    ready.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        typeof x.priority !== 'string' ||
        !x.priority.trim(),
    )
  )
    throw new SchedulingError('Invalid current ready identity or spare concurrency');
};
export function captureHighestReadyTaskPlanIdentity<P extends string>(
  ready: ReadonlyArray<ReadyPlanCandidate<P>>,
  taskId: string,
  spare: number,
  label: string,
): ReadyTaskPlanIdentity<P> {
  validateReady(ready, spare);
  if (typeof taskId !== 'string' || !taskId.trim())
    throw new SchedulingError('Invalid original pending task identity');
  const task = ready.find((t) => t.id === taskId),
    top = ready[0];
  if (!task || !top) throw new SchedulingError(label + ' task is not dependency-ready pending');
  if (task.priority !== top.priority)
    throw new SchedulingError(
      label + ' plan task is below the current highest ready priority tier',
    );
  if (spare === 0)
    throw new SchedulingError('No current spare concurrency for ' + label + ' planning');
  return {
    taskId,
    priority: task.priority,
    readyTaskIds: ready.map((t) => t.id),
    readyPriorityOrder: ready.map((t) => ({
      taskId: t.id,
      priority: t.priority,
    })),
    spareConcurrency: spare === Infinity ? null : spare,
  };
}
export function captureCompleteHighestReadyMenu<
  P extends string,
  T extends {
    readonly tasks: ReadonlyArray<{ readonly id: string }>;
    readonly maximumConcurrentJobs: number;
  },
>(ready: ReadonlyArray<ReadyPlanCandidate<P>>, spare: number, input: T) {
  validateReady(ready, spare);
  const r = structuredClone(input),
    top = ready[0];
  if (!Number.isSafeInteger(r.maximumConcurrentJobs) || r.maximumConcurrentJobs < 1)
    throw new SchedulingError('Invalid declared task concurrency cap');
  if (!top) throw new SchedulingError('No dependency-ready pending spin tasks');
  const tier = ready.filter((t) => t.priority === top.priority),
    byId = new Map(r.tasks.map((x) => [x.id, x]));
  if (
    byId.size !== r.tasks.length ||
    r.tasks.length !== tier.length ||
    tier.some((x) => !byId.has(x.id))
  )
    throw new SchedulingError(
      'Spin multiprogram menu must cover complete actual highest ready priority tier',
    );
  if (spare === 0)
    throw new SchedulingError('No current spare concurrency for spin multiprogram planning');
  const model = {
    ...r,
    tasks: tier.map((t) => byId.get(t.id)!),
    maximumConcurrentJobs: Math.min(r.maximumConcurrentJobs, spare),
  } as T;
  return {
    model,
    readyTaskIds: ready.map((t) => t.id),
    readyPriorityOrder: ready.map((t) => ({
      taskId: t.id,
      priority: t.priority,
    })),
    highestTierTaskIds: tier.map((t) => t.id),
    highestPriority: top.priority,
    spareConcurrency: spare === Infinity ? null : spare,
  };
}
type PlanIdentity = ReadyTaskPlanIdentity & {
  readonly model: unknown;
  readonly scope: string;
};
export function sameReadyTaskPlanIdentity(
  current: PlanIdentity,
  claimed: PlanIdentity,
  currentExtra: readonly unknown[] = [],
  claimedExtra: readonly unknown[] = [],
): boolean {
  const identity = (x: PlanIdentity) => [
    x.taskId,
    x.priority,
    x.readyTaskIds,
    x.readyPriorityOrder,
    x.spareConcurrency,
    x.model,
    x.scope,
  ];
  return (
    JSON.stringify([identity(current), currentExtra]) ===
    JSON.stringify([identity(claimed), claimedExtra])
  );
}

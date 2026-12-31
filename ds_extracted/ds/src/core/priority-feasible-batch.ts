export interface HallDeficiencyWitness {
  readonly taskIndices: readonly number[];
  readonly neighborAgentIndices: readonly number[];
}
/** Replay a Hall witness against the complete admitted eligibility universe. */
export function verifyHallDeficiency(
  tasks: number,
  agents: number,
  eligible: (task: number, agent: number) => boolean,
  witness: HallDeficiencyWitness,
): boolean {
  const left = new Set(witness.taskIndices),
    right = new Set(witness.neighborAgentIndices);
  if (
    left.size !== witness.taskIndices.length ||
    right.size !== witness.neighborAgentIndices.length ||
    left.size === 0 ||
    right.size >= left.size ||
    [...left].some((t) => !Number.isSafeInteger(t) || t < 0 || t >= tasks) ||
    [...right].some((a) => !Number.isSafeInteger(a) || a < 0 || a >= agents)
  )
    return false;
  const actual = new Set<number>();
  for (const t of left) for (let a = 0; a < agents; a++) if (eligible(t, a)) actual.add(a);
  return actual.size === right.size && [...actual].every((a) => right.has(a));
}
/** Ordered greedy admission into the transversal matroid of task sets that
 * admit an injective eligible-agent matching. Each augmentation preserves
 * earlier admitted tasks but may rematch their agents. This proves maximum
 * cardinality up to the cap and lexicographically earliest ordered task set;
 * it does not choose the objective-maximizing assignment of those tasks. */
export function selectPriorityFeasibleBatch<T, A>(
  tasks: readonly T[],
  agents: readonly A[],
  limit: number,
  eligible: (task: T, agent: A) => boolean,
) {
  if (!(limit === Infinity || (Number.isSafeInteger(limit) && limit >= 0)))
    throw new RangeError('Invalid matching admission cap');
  const cap = Math.min(limit, agents.length);
  const selected: T[] = [],
    selectedIndices: number[] = [];
  const taskAgent: number[] = [];
  const agentTask = new Array<number>(agents.length).fill(-1);
  const adjacency: number[][] = [];
  let firstDeficiency: HallDeficiencyWitness | null = null;
  for (let i = 0; i < tasks.length && selected.length < cap; i++) {
    const edges: number[] = [];
    for (let a = 0; a < agents.length; a++) if (eligible(tasks[i]!, agents[a]!)) edges.push(a);
    if (edges.length === 0) {
      firstDeficiency ??= { taskIndices: [i], neighborAgentIndices: [] };
      continue;
    }
    const start = adjacency.length;
    adjacency.push(edges);
    taskAgent.push(-1);
    const parentAgent = new Map<number, number>();
    const seenTasks = new Set([start]);
    const queue = [start];
    let free = -1;
    // Breadth-first alternating search, with no recursion or partial mutation.
    for (let at = 0; at < queue.length && free === -1; at++) {
      const t = queue[at]!;
      for (const a of adjacency[t]!) {
        if (parentAgent.has(a)) continue;
        parentAgent.set(a, t);
        const occupant = agentTask[a]!;
        if (occupant === -1) {
          free = a;
          break;
        }
        if (!seenTasks.has(occupant)) {
          seenTasks.add(occupant);
          queue.push(occupant);
        }
      }
    }
    if (free === -1) {
      // Exhausted alternating reachability: every reached agent is matched to
      // a reached prior task, while the new task is unmatched. Their complete
      // neighbor union is therefore strictly smaller than the reached tasks.
      if (firstDeficiency === null) {
        const taskIndices = [...seenTasks]
          .map((t) => (t === start ? i : selectedIndices[t]!))
          .sort((a, b) => a - b);
        const neighborAgentIndices = [...parentAgent.keys()].sort((a, b) => a - b);
        if (neighborAgentIndices.length >= taskIndices.length)
          throw new Error('Invalid Hall deficiency witness');
        firstDeficiency = { taskIndices, neighborAgentIndices };
      }
      adjacency.pop();
      taskAgent.pop();
      continue;
    }
    while (free !== -1) {
      const t = parentAgent.get(free);
      if (t === undefined) throw new Error('Broken matching augmenting path');
      const previous = taskAgent[t]!;
      taskAgent[t] = free;
      agentTask[free] = t;
      free = previous;
    }
    selected.push(tasks[i]!);
    selectedIndices.push(i);
  }
  if (
    taskAgent.length !== selected.length ||
    new Set(taskAgent).size !== selected.length ||
    taskAgent.some((a, t) => a < 0 || !adjacency[t]!.includes(a) || agentTask[a] !== t)
  )
    throw new Error('Invalid jointly feasible batch witness');
  return { selected, selectedIndices, assignment: taskAgent, firstDeficiency };
}

/** All eligible agents for the first selected task that can extend to an
 * injective assignment of every selected task. Starting from a known full
 * matching, delete the first task's edge. Reverse alternating reachability
 * from now-free agents finds exactly the possible replacements without an
 * independent matching search per candidate. */
export function extendableFirstTaskAgents<T, A>(
  selected: readonly T[],
  agents: readonly A[],
  assignment: readonly number[],
  eligible: (task: T, agent: A) => boolean,
): number[] {
  if (
    selected.length === 0 ||
    selected.length !== assignment.length ||
    selected.length > agents.length ||
    new Set(assignment).size !== assignment.length ||
    assignment.some(
      (a, t) =>
        !Number.isSafeInteger(a) ||
        a < 0 ||
        a >= agents.length ||
        !eligible(selected[t]!, agents[a]!),
    )
  )
    throw new RangeError('Invalid full matching witness');
  const occupied = new Set(assignment.slice(1));
  const predecessors = Array.from({ length: agents.length }, () => [] as number[]);
  // An agent currently occupied by task t may be freed by moving t to b.
  for (let t = 1; t < selected.length; t++) {
    const occupant = assignment[t]!;
    for (let b = 0; b < agents.length; b++)
      if (b !== occupant && eligible(selected[t]!, agents[b]!)) predecessors[b]!.push(occupant);
  }
  const reachable = new Set<number>();
  for (let a = 0; a < agents.length; a++) if (!occupied.has(a)) reachable.add(a);
  // Set iteration visits newly appended entries, exactly a reverse BFS.
  for (const free of reachable) for (const a of predecessors[free]!) reachable.add(a);
  return agents.flatMap((agent, a) =>
    reachable.has(a) && eligible(selected[0]!, agent) ? [a] : [],
  );
}

/** Shared predicate-budget boundary for a single immutable planning round.
 * A spent budget never exposes a partial plan as a maximum matching. */
export function planBoundedPriorityMatching<T, A>(
  tasks: readonly T[],
  agents: readonly A[],
  limit: number,
  maxChecks: number,
  predicate: (task: T, agent: A) => boolean,
) {
  if (!Number.isSafeInteger(maxChecks) || maxChecks < 0 || maxChecks > 20_000_000)
    throw new RangeError('Invalid matching eligibility budget');
  class Exhausted extends Error {}
  let checks = 0;
  const cache = new Map<T, Map<A, boolean>>();
  const eligible = (task: T, agent: A) => {
    let row = cache.get(task);
    if (row === undefined) {
      row = new Map<A, boolean>();
      cache.set(task, row);
    }
    const existing = row.get(agent);
    if (existing !== undefined) return existing;
    if (checks >= maxChecks) throw new Exhausted();
    checks++;
    const answer = predicate(task, agent);
    row.set(agent, answer);
    return answer;
  };
  try {
    const plan = selectPriorityFeasibleBatch(tasks, agents, limit, eligible);
    const extendableAgentIndices =
      plan.selected.length === 0
        ? []
        : extendableFirstTaskAgents(plan.selected, agents, plan.assignment, eligible);
    if (plan.firstDeficiency !== null) {
      const witness = plan.firstDeficiency;
      if (
        !verifyHallDeficiency(
          tasks.length,
          agents.length,
          (t, a) => eligible(tasks[t]!, agents[a]!),
          witness,
        )
      )
        throw new Error('Matching Hall witness failed complete eligibility replay');
    }
    return { status: 'certified' as const, checks, plan, extendableAgentIndices };
  } catch (e) {
    if (!(e instanceof Exhausted)) throw e;
    return { status: 'budget-exhausted' as const, checks, plan: null, extendableAgentIndices: [] };
  }
}

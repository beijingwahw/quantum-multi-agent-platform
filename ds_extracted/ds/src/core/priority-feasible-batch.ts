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
  for (let i = 0; i < tasks.length && selected.length < cap; i++) {
    const edges: number[] = [];
    for (let a = 0; a < agents.length; a++) if (eligible(tasks[i]!, agents[a]!)) edges.push(a);
    if (edges.length === 0) continue;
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
  return { selected, selectedIndices, assignment: taskAgent };
}

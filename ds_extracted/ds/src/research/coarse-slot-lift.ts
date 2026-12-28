/** Exact lift certificate for a coarse preemptive slot-capacity schedule. */
import { createHash } from 'node:crypto';

export interface FineSlotTask {
  readonly id: string;
  /** Half-open release/deadline window in integer slot indices. */
  readonly releaseSlot: number;
  readonly deadlineSlot: number;
  /** One task uses at most one capacity unit per fine slot. */
  readonly workUnits: number;
}
export interface CoarseSlotBucket {
  readonly id: string;
  readonly startSlot: number;
  readonly endSlot: number;
}
export interface CoarseSlotAllocation {
  readonly taskId: string;
  readonly bucketId: string;
  readonly units: number;
}
export interface CoarseSlotLiftRequest {
  readonly contextId: string;
  readonly slotCapacity: readonly number[];
  readonly tasks: readonly FineSlotTask[];
  readonly buckets: readonly CoarseSlotBucket[];
  readonly allocations: readonly CoarseSlotAllocation[];
  readonly maxWork?: number;
}
export interface FineSlotAssignment {
  readonly taskId: string;
  readonly slots: readonly number[];
}
export interface CoarseSlotCutWitness {
  readonly bucketId: string;
  readonly requiredUnits: number;
  readonly maxFlowUnits: number;
  readonly reachableTaskIds: readonly string[];
  readonly reachableSlots: readonly number[];
  readonly cutCapacity: number;
  readonly partialAssignments: readonly FineSlotAssignment[];
  readonly deficit: number;
}
export interface CoarseSlotLiftReport {
  readonly modelDigest: string;
  readonly status: 'feasible' | 'coarse-infeasible' | 'fine-infeasible' | 'budget-exhausted';
  readonly reason: string | null;
  readonly fineAssignments: readonly FineSlotAssignment[] | null;
  readonly cutWitness: CoarseSlotCutWitness | null;
  readonly workUnits: number;
  readonly quantumAdvantageClaimAllowed: false;
}
interface Edge {
  to: number;
  reverse: number;
  capacity: number;
  original: number;
}
const MAX_WORK = 5_000_000,
  MAX_EDGES = 100_000;
function validId(id: unknown): id is string {
  return typeof id === 'string' && id.trim().length > 0;
}
function integer(v: number, min = 0): boolean {
  return Number.isSafeInteger(v) && v >= min;
}
function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function idList(value: unknown): value is readonly string[] {
  if (!Array.isArray(value)) return false;
  return Array.from(value).every(validId);
}
function slotList(value: unknown): value is readonly number[] {
  if (!Array.isArray(value)) return false;
  return Array.from(value).every((v: unknown) => typeof v === 'number' && integer(v));
}
function assignmentList(value: unknown): value is readonly FineSlotAssignment[] {
  if (!Array.isArray(value)) return false;
  return Array.from(value).every((v: unknown) => {
    if (typeof v !== 'object' || v === null) return false;
    const row = v as { taskId?: unknown; slots?: unknown };
    return validId(row.taskId) && slotList(row.slots);
  });
}
class LiftBudgetExceeded extends Error {}

function prepare(request: CoarseSlotLiftRequest) {
  const { contextId, slotCapacity, tasks, buckets, allocations } = request;
  const horizon = slotCapacity.length,
    maxWork = request.maxWork ?? MAX_WORK;
  if (
    !validId(contextId) ||
    horizon < 1 ||
    horizon > 2048 ||
    tasks.length < 1 ||
    tasks.length > 256 ||
    buckets.length < 1 ||
    buckets.length > horizon ||
    allocations.length > tasks.length * buckets.length ||
    !integer(maxWork, 1) ||
    maxWork > MAX_WORK ||
    Array.from(slotCapacity).some((c) => !integer(c))
  )
    throw new RangeError('Invalid bounded coarse slot lift context');
  const sortedTasks = [...tasks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    taskById = new Map<string, FineSlotTask>();
  for (const t of sortedTasks) {
    if (
      !validId(t.id) ||
      taskById.has(t.id) ||
      !integer(t.releaseSlot) ||
      !integer(t.deadlineSlot, 1) ||
      t.releaseSlot >= t.deadlineSlot ||
      t.deadlineSlot > horizon ||
      !integer(t.workUnits, 1) ||
      t.workUnits > t.deadlineSlot - t.releaseSlot
    )
      throw new RangeError('Invalid or duplicate fine slot task');
    taskById.set(t.id, t);
  }
  const bucketById = new Map<string, CoarseSlotBucket>();
  let cursor = 0;
  for (const b of buckets) {
    if (
      !validId(b.id) ||
      bucketById.has(b.id) ||
      b.startSlot !== cursor ||
      !integer(b.endSlot, 1) ||
      b.endSlot <= cursor ||
      b.endSlot > horizon
    )
      throw new RangeError('Coarse buckets must form an ordered contiguous partition');
    bucketById.set(b.id, b);
    cursor = b.endSlot;
  }
  if (cursor !== horizon)
    throw new RangeError('Coarse bucket partition does not cover the fine horizon');
  const byBucket = new Map<string, Map<string, number>>();
  for (const b of buckets) byBucket.set(b.id, new Map());
  const taskTotals = new Map<string, number>();
  for (const a of allocations) {
    if (
      !taskById.has(a.taskId) ||
      !bucketById.has(a.bucketId) ||
      !integer(a.units) ||
      a.units > horizon
    )
      throw new RangeError('Invalid coarse allocation identity or units');
    const entries = byBucket.get(a.bucketId)!;
    if (entries.has(a.taskId)) throw new RangeError('Duplicate coarse task/bucket allocation');
    entries.set(a.taskId, a.units);
    taskTotals.set(a.taskId, (taskTotals.get(a.taskId) ?? 0) + a.units);
  }
  const modelDigest = hash({
    contextId,
    slotCapacity,
    tasks: sortedTasks.map((t) => ({
      id: t.id,
      releaseSlot: t.releaseSlot,
      deadlineSlot: t.deadlineSlot,
      workUnits: t.workUnits,
    })),
    buckets: buckets.map((b) => ({ id: b.id, startSlot: b.startSlot, endSlot: b.endSlot })),
    allocations: buckets.map((b) => [
      b.id,
      sortedTasks.map((t) => [t.id, byBucket.get(b.id)!.get(t.id) ?? 0]),
    ]),
  });
  return { horizon, maxWork, sortedTasks, taskById, bucketById, byBucket, taskTotals, modelDigest };
}
type Prepared = ReturnType<typeof prepare>;

function coarseViolation(request: CoarseSlotLiftRequest, p: Prepared): string | null {
  for (const t of p.sortedTasks)
    if ((p.taskTotals.get(t.id) ?? 0) !== t.workUnits)
      return `Task ${t.id} work conservation failed`;
  for (const b of request.buckets) {
    const entries = p.byBucket.get(b.id)!;
    const active = p.sortedTasks.filter((t) => (entries.get(t.id) ?? 0) > 0);
    const required = active.reduce((sum, t) => sum + entries.get(t.id)!, 0);
    let capacity = 0;
    for (let slot = b.startSlot; slot < b.endSlot; slot++)
      capacity += Math.min(active.length, request.slotCapacity[slot]!);
    if (required > capacity) return `Bucket ${b.id} capacity failed`;
    for (const t of active) {
      const available = Math.max(
        0,
        Math.min(b.endSlot, t.deadlineSlot) - Math.max(b.startSlot, t.releaseSlot),
      );
      if (entries.get(t.id)! > available) return `Task ${t.id} exceeds its bucket window`;
    }
  }
  return null;
}

/** Independently verify the certificate without rerunning the flow algorithm.
 * For a failure certificate, the partial primal schedule and explicit cut
 * meet at the same integer max-flow value, below the required bucket work. */
export function verifyCoarseSlotLift(
  request: CoarseSlotLiftRequest,
  report: CoarseSlotLiftReport,
): boolean {
  const p = prepare(request);
  const declaredAdvantage: unknown = report.quantumAdvantageClaimAllowed;
  if (report.modelDigest !== p.modelDigest || declaredAdvantage !== false) return false;
  const violation = coarseViolation(request, p);
  if (report.status === 'coarse-infeasible')
    return (
      violation !== null &&
      report.reason === violation &&
      report.fineAssignments === null &&
      report.cutWitness === null
    );
  if (violation !== null) return false;
  if (report.status === 'feasible') {
    const witness = report.fineAssignments;
    if (
      !assignmentList(witness) ||
      witness.length !== p.sortedTasks.length ||
      report.reason !== null ||
      report.cutWitness !== null
    )
      return false;
    const seen = new Set<string>(),
      used = new Array<number>(p.horizon).fill(0),
      slotBucket = new Array<string>(p.horizon);
    for (const b of request.buckets)
      for (let s = b.startSlot; s < b.endSlot; s++) slotBucket[s] = b.id;
    for (const row of witness) {
      const t = p.taskById.get(row.taskId);
      if (
        !t ||
        seen.has(t.id) ||
        row.slots.length !== t.workUnits ||
        new Set(row.slots).size !== row.slots.length
      )
        return false;
      seen.add(t.id);
      const counts = new Map<string, number>();
      for (const slot of row.slots) {
        if (
          !integer(slot) ||
          slot < t.releaseSlot ||
          slot >= t.deadlineSlot ||
          ++used[slot]! > request.slotCapacity[slot]!
        )
          return false;
        const id = slotBucket[slot]!;
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      for (const b of request.buckets)
        if ((counts.get(b.id) ?? 0) !== (p.byBucket.get(b.id)!.get(t.id) ?? 0)) return false;
    }
    return seen.size === p.sortedTasks.length;
  }
  if (report.status !== 'fine-infeasible' || report.fineAssignments !== null || !report.cutWitness)
    return false;
  const c = report.cutWitness,
    b = p.bucketById.get(c.bucketId);
  if (!b || report.reason !== `Bucket ${b.id} has no fine-slot lift`) return false;
  const entries = p.byBucket.get(b.id)!,
    active = p.sortedTasks.filter((t) => (entries.get(t.id) ?? 0) > 0),
    activeIds = new Set(active.map((t) => t.id)),
    required = active.reduce((sum, t) => sum + entries.get(t.id)!, 0);
  if (
    !integer(c.maxFlowUnits) ||
    c.requiredUnits !== required ||
    c.deficit !== required - c.maxFlowUnits ||
    c.deficit <= 0 ||
    c.cutCapacity !== c.maxFlowUnits ||
    !idList(c.reachableTaskIds) ||
    !slotList(c.reachableSlots) ||
    !assignmentList(c.partialAssignments)
  )
    return false;
  const taskSide = new Set(c.reachableTaskIds),
    slotSide = new Set(c.reachableSlots);
  if (
    taskSide.size !== c.reachableTaskIds.length ||
    slotSide.size !== c.reachableSlots.length ||
    c.reachableTaskIds.some((id) => !activeIds.has(id)) ||
    c.reachableSlots.some((s) => !integer(s) || s < b.startSlot || s >= b.endSlot)
  )
    return false;
  let cut = 0;
  for (const t of active) {
    if (!taskSide.has(t.id)) cut += entries.get(t.id)!;
    else
      for (
        let s = Math.max(b.startSlot, t.releaseSlot);
        s < Math.min(b.endSlot, t.deadlineSlot);
        s++
      )
        if (!slotSide.has(s)) cut++;
  }
  for (const s of slotSide) cut += Math.min(active.length, request.slotCapacity[s]!);
  if (cut !== c.cutCapacity) return false;
  let partialFlow = 0;
  const used = new Array<number>(p.horizon).fill(0),
    seen = new Set<string>();
  if (c.partialAssignments.length !== active.length) return false;
  for (const row of c.partialAssignments) {
    if (
      !activeIds.has(row.taskId) ||
      seen.has(row.taskId) ||
      row.slots.length > entries.get(row.taskId)! ||
      new Set(row.slots).size !== row.slots.length
    )
      return false;
    seen.add(row.taskId);
    const t = p.taskById.get(row.taskId)!;
    partialFlow += row.slots.length;
    for (const s of row.slots)
      if (
        !integer(s) ||
        s < b.startSlot ||
        s >= b.endSlot ||
        s < t.releaseSlot ||
        s >= t.deadlineSlot ||
        ++used[s]! > request.slotCapacity[s]!
      )
        return false;
  }
  return seen.size === active.length && partialFlow === cut;
}

/** The coarse grid is a relaxation; within a bucket, an integral bipartite
 * max-flow enforces genuine time-varying capacity and one-unit task/slot
 * constraints. Failed lifts return primal/dual witnesses.
 * This does not cover nonpreemptive jobs, precedence or heterogeneous
 * resources. Inspired by temporal problem compression in arXiv:2612.27536v1
 * §IV-B; the paper's microgrid model is not reproduced here. */
export function liftCoarseSlotSchedule(request: CoarseSlotLiftRequest): CoarseSlotLiftReport {
  const { slotCapacity, buckets } = request;
  const p = prepare(request),
    { maxWork, sortedTasks, byBucket, modelDigest } = p;
  let workUnits = 0;
  function result(
    status: CoarseSlotLiftReport['status'],
    reason: string | null,
    cutWitness: CoarseSlotCutWitness | null = null,
    fineAssignments: CoarseSlotLiftReport['fineAssignments'] = null,
  ): CoarseSlotLiftReport {
    return {
      modelDigest,
      status,
      reason,
      cutWitness,
      fineAssignments,
      workUnits,
      quantumAdvantageClaimAllowed: false,
    };
  }
  const violation = coarseViolation(request, p);
  if (violation !== null) return result('coarse-infeasible', violation);
  function tick() {
    if (++workUnits > maxWork) throw new LiftBudgetExceeded();
  }
  const fineAssignments = new Map(sortedTasks.map((t) => [t.id, [] as number[]]));
  let edgeCount = 0;
  for (const bucket of buckets) {
    const entries = byBucket.get(bucket.id)!;
    const active = sortedTasks.filter((t) => (entries.get(t.id) ?? 0) > 0);
    const required = active.reduce((sum, t) => sum + entries.get(t.id)!, 0);
    if (required === 0) continue;
    const size = bucket.endSlot - bucket.startSlot;
    const capacity = Array.from({ length: size }, (_, j) =>
      Math.min(active.length, slotCapacity[bucket.startSlot + j]!),
    );
    const source = 0,
      slotBase = 1 + active.length,
      sink = slotBase + size,
      V = sink + 1;
    const graph: Edge[][] = Array.from({ length: V }, () => []);
    const assignmentEdges: Array<{ taskId: string; slot: number; edge: Edge }> = [];
    function add(from: number, to: number, cap: number): Edge {
      if (++edgeCount > MAX_EDGES) throw new LiftBudgetExceeded();
      tick();
      const forward: Edge = { to, reverse: graph[to]!.length, capacity: cap, original: cap };
      graph[from]!.push(forward);
      graph[to]!.push({ to: from, reverse: graph[from]!.length - 1, capacity: 0, original: 0 });
      return forward;
    }
    const levels = new Int32Array(V),
      next = new Int32Array(V);
    function bfs(): boolean {
      levels.fill(-1);
      levels[source] = 0;
      const queue = [source];
      for (const v of queue)
        for (const e of graph[v]!) {
          tick();
          if (e.capacity > 0 && levels[e.to] === -1) {
            levels[e.to] = levels[v]! + 1;
            queue.push(e.to);
          }
        }
      return levels[sink] !== -1;
    }
    function dfs(v: number, limit: number): number {
      if (v === sink) return limit;
      while (next[v]! < graph[v]!.length) {
        tick();
        const e = graph[v]![next[v]!]!;
        if (e.capacity > 0 && levels[e.to] === levels[v]! + 1) {
          const pushed = dfs(e.to, Math.min(limit, e.capacity));
          if (pushed > 0) {
            e.capacity -= pushed;
            graph[e.to]![e.reverse]!.capacity += pushed;
            return pushed;
          }
        }
        next[v]!++;
      }
      return 0;
    }
    try {
      active.forEach((t, i) => {
        add(source, 1 + i, entries.get(t.id)!);
        for (
          let slot = Math.max(bucket.startSlot, t.releaseSlot);
          slot < Math.min(bucket.endSlot, t.deadlineSlot);
          slot++
        ) {
          const edge = add(1 + i, slotBase + slot - bucket.startSlot, 1);
          assignmentEdges.push({ taskId: t.id, slot, edge });
        }
      });
      for (let j = 0; j < size; j++) add(slotBase + j, sink, capacity[j]!);
      let flow = 0;
      while (flow < required && bfs()) {
        next.fill(0);
        let pushed: number;
        while (flow < required && (pushed = dfs(source, required - flow)) > 0) flow += pushed;
      }
      if (flow !== required) {
        // Last unsuccessful BFS is the residual reachable set. Recompute
        // original cut capacity independently from all crossing forward arcs.
        let cutCapacity = 0;
        for (let v = 0; v < V; v++)
          if (levels[v] !== -1)
            for (const e of graph[v]!) {
              tick();
              if (levels[e.to] === -1) cutCapacity += e.original;
            }
        if (cutCapacity !== flow || flow >= required)
          throw new Error('Residual cut contradicts the integral flow');
        const partial = new Map(active.map((t) => [t.id, [] as number[]]));
        for (const a of assignmentEdges)
          if (a.edge.original - a.edge.capacity === 1) partial.get(a.taskId)!.push(a.slot);
        const failed = result('fine-infeasible', `Bucket ${bucket.id} has no fine-slot lift`, {
          bucketId: bucket.id,
          requiredUnits: required,
          maxFlowUnits: flow,
          cutCapacity,
          deficit: required - flow,
          reachableTaskIds: active.filter((_, i) => levels[1 + i] !== -1).map((t) => t.id),
          reachableSlots: Array.from({ length: size }, (_, j) => j)
            .filter((j) => levels[slotBase + j] !== -1)
            .map((j) => bucket.startSlot + j),
          partialAssignments: active.map((t) => ({ taskId: t.id, slots: partial.get(t.id)! })),
        });
        if (!verifyCoarseSlotLift(request, failed))
          throw new Error('Independent partial flow/cut verification failed');
        return failed;
      }
      for (const a of assignmentEdges)
        if (a.edge.original - a.edge.capacity === 1) fineAssignments.get(a.taskId)!.push(a.slot);
    } catch (err) {
      if (err instanceof LiftBudgetExceeded)
        return result('budget-exhausted', 'Fine-slot lift work/edge limit exceeded');
      throw err;
    }
  }
  const witness = sortedTasks.map((t) => ({
    taskId: t.id,
    slots: fineAssignments.get(t.id)!.sort((a, b) => a - b),
  }));
  const lifted = result('feasible', null, null, witness);
  if (!verifyCoarseSlotLift(request, lifted))
    throw new Error('Independent fine assignment witness verification failed');
  return lifted;
}

import { createHash } from 'node:crypto';
import type {
  FixedIntervalCapacityRequest,
  optimizeFixedIntervalCapacity,
} from './fixed-interval-capacity-flow.js';
export type FixedIntervalFlowReport = ReturnType<typeof optimizeFixedIntervalCapacity>;
/** Independently validate all original timeline arcs, integral flow, residual
 * potential inequalities and actual unary resource assignment. No optimizer
 * execution is needed to certify the complete optimality witness. */
export function verifyFixedIntervalFlow(
  input: FixedIntervalCapacityRequest,
  claimed: FixedIntervalFlowReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    c = structuredClone(claimed);
  if (
    !Number.isSafeInteger(maxReplayWork) ||
    maxReplayWork < 1 ||
    maxReplayWork > 2000000 ||
    !Number.isSafeInteger(r.resources) ||
    r.resources < 1 ||
    r.resources > 64 ||
    r.tasks.length < 1 ||
    r.tasks.length > 512
  )
    throw new RangeError('Invalid bounded interval flow replay');
  const scope =
    'independent-fixed-interval-flow-feasibility-and-residual-dual-optimality-proof' as const;
  if (c.certificate === null)
    return { status: 'unproved-claimed-flow' as const, scope, certificate: null };
  const v = c.certificate,
    seen = new Set<string>();
  for (const t of r.tasks) {
    if (
      typeof t.id !== 'string' ||
      !t.id.trim() ||
      t.id.length > 256 ||
      seen.has(t.id) ||
      !Number.isSafeInteger(t.start) ||
      t.start < 0 ||
      !Number.isSafeInteger(t.end) ||
      t.end <= t.start ||
      !Number.isSafeInteger(t.value)
    )
      throw new RangeError('Invalid original interval flow task');
    seen.add(t.id);
  }
  const times = [...new Set(r.tasks.flatMap((t) => [t.start, t.end]))].sort((a, b) => a - b),
    index = new Map(times.map((t, i) => [t, i])),
    N = times.length;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  if (
    v.modelDigest !==
      createHash('sha256')
        .update(JSON.stringify([r.tasks, r.resources]))
        .digest('hex') ||
    v.resources !== r.resources ||
    v.times.length !== N ||
    v.times.some((t, i) => t !== times[i]) ||
    v.potentials.length !== N
  )
    return mismatch('original resource timeline identity');
  const expected = [
    ...times.slice(0, -1).map((_, i) => ({
      from: i,
      to: i + 1,
      capacity: r.resources,
      cost: '0',
      taskId: null as string | null,
    })),
    ...r.tasks.map((t) => ({
      from: index.get(t.start)!,
      to: index.get(t.end)!,
      capacity: 1,
      cost: (-BigInt(t.value)).toString(),
      taskId: t.id,
    })),
  ];
  if (v.arcs.length !== expected.length || v.assignments.length > r.tasks.length)
    return mismatch('original arc or assignment population');
  const integer = (x: unknown): x is string =>
    typeof x === 'string' && x.length <= 128 && /^(0|-?[1-9][0-9]*)$/.test(x);
  if (!v.potentials.every(integer) || !integer(v.objectiveValue))
    return mismatch('invalid exact potential or objective');
  const potentials = v.potentials.map(BigInt),
    flow = Array<bigint>(N).fill(0n),
    selected = new Set<string>();
  let work = 0,
    cost = 0n;
  for (const [i, arc] of v.arcs.entries()) {
    if (work === maxReplayWork)
      return { status: 'replay-work-exhausted' as const, scope, certificate: null };
    work++;
    const a = expected[i]!;
    if (
      arc.from !== a.from ||
      arc.to !== a.to ||
      arc.capacity !== a.capacity ||
      arc.cost !== a.cost ||
      arc.taskId !== a.taskId ||
      !Number.isSafeInteger(arc.flow) ||
      arc.flow < 0 ||
      arc.flow > arc.capacity
    )
      return mismatch('original arc identity or integral capacity');
    const f = BigInt(arc.flow),
      c = BigInt(arc.cost);
    flow[arc.from] = flow[arc.from]! + f;
    flow[arc.to] = flow[arc.to]! - f;
    cost += f * c;
    const reduced = c + potentials[arc.from]! - potentials[arc.to]!;
    if ((arc.flow < arc.capacity && reduced < 0n) || (arc.flow > 0 && reduced > 0n))
      return mismatch('negative reduced cost residual');
    if (arc.taskId !== null && arc.flow === 1) selected.add(arc.taskId);
  }
  if (
    flow.some(
      (x, i) => x !== (i === 0 ? BigInt(r.resources) : i === N - 1 ? -BigInt(r.resources) : 0n),
    ) ||
    -cost !== BigInt(v.objectiveValue)
  )
    return mismatch('integral flow conservation or objective');
  if (v.assignments.length !== selected.size)
    return mismatch('incomplete selected task assignment');
  const byId = new Map(r.tasks.map((t) => [t.id, t])),
    assignmentIds = new Set<string>(),
    available = Array<number>(r.resources).fill(0);
  for (const a of [...v.assignments].sort((x, y) => x.start - y.start || x.end - y.end)) {
    if (work === maxReplayWork)
      return { status: 'replay-work-exhausted' as const, scope, certificate: null };
    work++;
    const task = byId.get(a.taskId);
    if (
      !task ||
      !selected.has(a.taskId) ||
      assignmentIds.has(a.taskId) ||
      a.start !== task.start ||
      a.end !== task.end ||
      !Number.isSafeInteger(a.resource) ||
      a.resource < 0 ||
      a.resource >= r.resources ||
      available[a.resource]! > a.start
    )
      return mismatch('invalid selected resource assignment');
    assignmentIds.add(a.taskId);
    available[a.resource] = a.end;
  }
  return {
    status: 'verified-optimal' as const,
    scope,
    certificate: {
      modelDigest: v.modelDigest,
      objectiveValue: v.objectiveValue,
      selectedTasks: selected.size,
      work,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}

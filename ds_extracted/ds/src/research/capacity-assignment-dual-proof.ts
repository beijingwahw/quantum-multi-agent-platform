import { createHash } from 'node:crypto';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import type { CapacityDualReport, AdmissionCandidate } from '../core/admission-control.js';

export interface CapacityAssignmentModel {
  readonly agentIds: readonly string[];
  readonly capacities: readonly number[];
  readonly taskIds: readonly string[];
  /** null denotes a HARD forbidden edge; negative finite scores may be discarded. */
  readonly scores: ReadonlyArray<ReadonlyArray<number | null>>;
}
export interface CapacityAssignmentPrimalDualWitness {
  readonly assignment: readonly number[];
  readonly agentPrices: readonly number[];
  readonly taskPrices: readonly number[];
}
export interface CapacityAssignmentDualProof {
  readonly problemDigest: string;
  readonly witnessDigest: string;
  readonly status: 'proven-optimal' | 'feasible-gap';
  readonly exactWelfareNumerator: string;
  readonly exactDualUpperNumerator: string;
  readonly exactGapNumerator: string;
  readonly exponent2: -1074;
  readonly welfareApprox: number | null;
  readonly upperApprox: number | null;
  readonly report:
    | (CapacityDualReport & {
        readonly source: 'verified-capacity-assignment-primal-dual';
        readonly problemDigest: string;
      })
    | null;
}
const id = (x: unknown): x is string =>
  typeof x === 'string' && x.trim().length > 0 && x.length <= 256;
const isArray = (v: unknown): boolean => Array.isArray(v);
const hasObject = (v: unknown): boolean => typeof v === 'object' && v !== null;
const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function allIds(values: readonly string[]): boolean {
  return isArray(values) && Array.from(values).every(id) && new Set(values).size === values.length;
}
function validate(m: CapacityAssignmentModel) {
  const { agentIds, capacities, taskIds, scores } = m;
  if (
    !isArray(agentIds) ||
    agentIds.length < 1 ||
    agentIds.length > 128 ||
    !isArray(taskIds) ||
    taskIds.length > 256 ||
    !allIds(agentIds) ||
    !allIds(taskIds) ||
    !isArray(capacities) ||
    capacities.length !== agentIds.length ||
    Array.from(capacities).some((x) => !Number.isSafeInteger(x) || x < 0) ||
    !isArray(scores) ||
    scores.length !== taskIds.length
  )
    throw new RangeError('Invalid bounded capacity assignment dimensions');
  for (const row of scores)
    if (
      !isArray(row) ||
      row.length !== agentIds.length ||
      Array.from(row).some((v) => v !== null && !Number.isFinite(v))
    )
      throw new RangeError('Invalid capacity assignment score matrix');
  return {
    agentIds,
    capacities,
    taskIds,
    scores,
    problemDigest: digest({
      agentIds: [...agentIds],
      capacities: [...capacities],
      taskIds: [...taskIds],
      scores: scores.map((row) => [...row]),
    }),
  };
}
function prices(values: readonly number[], n: number): bigint[] {
  if (
    !isArray(values) ||
    values.length !== n ||
    Array.from(values).some((v) => !Number.isFinite(v) || v < 0)
  )
    throw new RangeError('Invalid finite nonnegative dual prices');
  return values.map(exactBinary64Units);
}
/** LP dual for free-disposal capacitated bipartite assignment:
 * max sum s_ta x_ta, sum_a x_ta<=1, sum_t x_ta<=cap_a, x>=0.
 * dual min sum_t sigma_t + sum_a cap_a rho_a, rho_a+sigma_t>=s_ta.
 * Independently validate every forbidden edge, primal occupancy and dual
 * inequality using exact finite binary64 units. Equality proves optimum
 * without trusting a solver's status, even for a roundoff-sized difference.
 */
export function verifyCapacityAssignmentDual(
  m: CapacityAssignmentModel,
  w: CapacityAssignmentPrimalDualWitness,
): CapacityAssignmentDualProof {
  const { agentIds, capacities, taskIds, scores, problemDigest } = validate(m);
  const a = prices(w.agentPrices, agentIds.length),
    t = prices(w.taskPrices, taskIds.length);
  if (!isArray(w.assignment) || w.assignment.length !== taskIds.length)
    throw new RangeError('Invalid assignment dimensions');
  const used = new Array<number>(agentIds.length).fill(0);
  let welfare = 0n;
  for (let i = 0; i < taskIds.length; i++) {
    const selected = w.assignment[i]!;
    if (!Number.isSafeInteger(selected) || selected < -1 || selected >= agentIds.length)
      throw new RangeError('Invalid assigned agent index');
    if (selected === -1) continue;
    const score = scores[i]![selected];
    if (score === null || score === undefined)
      throw new RangeError('Primal witness uses forbidden edge');
    if (++used[selected]! > capacities[selected]!)
      throw new RangeError('Primal witness exceeds agent capacity');
    welfare += exactBinary64Units(score);
  }
  for (let i = 0; i < taskIds.length; i++)
    for (let j = 0; j < agentIds.length; j++) {
      const score = scores[i]![j];
      if (score !== null && score !== undefined && a[j]! + t[i]! < exactBinary64Units(score))
        throw new RangeError('Dual witness violates eligible score inequality');
    }
  const upper =
    a.reduce((sum, p, j) => sum + BigInt(capacities[j]!) * p, 0n) +
    t.reduce((sum, p) => sum + p, 0n);
  const gap = upper - welfare;
  if (gap < 0n) throw new Error('Weak duality invariant failed');
  const report =
    gap === 0n
      ? {
          agents: agentIds.map((agentId, j) => ({
            agentId,
            shadowPrice: w.agentPrices[j]!,
            saturated: used[j] === capacities[j],
          })),
          dualCertified: true,
          source: 'verified-capacity-assignment-primal-dual' as const,
          problemDigest,
        }
      : null;
  if (report?.agents.some((r) => !r.saturated && r.shadowPrice !== 0))
    throw new Error('Complementarity invariant failed');
  return {
    problemDigest,
    witnessDigest: digest({
      problemDigest,
      assignment: [...w.assignment],
      agentPrices: [...w.agentPrices],
      taskPrices: [...w.taskPrices],
    }),
    status: gap === 0n ? 'proven-optimal' : 'feasible-gap',
    exactWelfareNumerator: welfare.toString(),
    exactDualUpperNumerator: upper.toString(),
    exactGapNumerator: gap.toString(),
    exponent2: -1074,
    welfareApprox: roundExactBinary64Units(welfare, 1n),
    upperApprox: roundExactBinary64Units(upper, 1n),
    report,
  };
}
/** Direct LP extension certificate: add a new task at zero dual price.
 * If every eligible score <= verified capacity price, existing feasible
 * assignment remains optimal and incremental welfare is exactly zero.
 * A violated inequality is only unresolved, not proof of positive gain. */
export function verifyCapacityAdmissionExtension(
  m: CapacityAssignmentModel,
  w: CapacityAssignmentPrimalDualWitness,
  candidate: AdmissionCandidate,
) {
  const proof = verifyCapacityAssignmentDual(m, w);
  if (proof.status !== 'proven-optimal')
    throw new RangeError('Admission extension requires exact primal-dual equality');
  if (
    !id(candidate.taskId) ||
    m.taskIds.includes(candidate.taskId) ||
    !isArray(candidate.scores) ||
    candidate.scores.length > m.agentIds.length
  )
    throw new RangeError('Invalid new candidate identity or edge set');
  const index = new Map(m.agentIds.map((agentId, i) => [agentId, i])),
    seen = new Set<string>();
  const unresolved: string[] = [];
  for (const edge of candidate.scores) {
    if (!hasObject(edge)) throw new RangeError('Malformed candidate edge');
    const j = index.get(edge.agentId);
    if (j === undefined || seen.has(edge.agentId) || !Number.isFinite(edge.score))
      throw new RangeError('Unknown, duplicate or malformed candidate edge');
    seen.add(edge.agentId);
    if (exactBinary64Units(edge.score) > exactBinary64Units(w.agentPrices[j]!))
      unresolved.push(edge.agentId);
  }
  return {
    problemDigest: proof.problemDigest,
    witnessDigest: proof.witnessDigest,
    extensionDigest: digest({
      witnessDigest: proof.witnessDigest,
      taskId: candidate.taskId,
      scores: candidate.scores.map((e) => ({ agentId: e.agentId, score: e.score })),
    }),
    status:
      unresolved.length === 0
        ? ('proven-zero-incremental-welfare' as const)
        : ('unresolved' as const),
    incrementalWelfareUpperNumerator: unresolved.length === 0 ? '0' : null,
    unresolvedAgents: unresolved,
  };
}

/** Hard all-task eligibility diagnostic for the capacitated bipartite model.
 * Null edges are forbidden; every finite score is eligible regardless of
 * sign. Not the free-disposal welfare optimization of the LP above. */
export function certifyCapacityAssignmentFeasibility(input: CapacityAssignmentModel) {
  const m = validate(structuredClone(input)),
    taskCount = m.taskIds.length,
    agentCount = m.agentIds.length;
  const assignment = new Array<number>(taskCount).fill(-1),
    owners = Array.from({ length: agentCount }, () => new Set<number>()),
    edges = m.scores.map((row) => row.flatMap((score, a) => (score === null ? [] : [a])));
  let matched = 0;
  for (let start = 0; start < taskCount; start++) {
    const queue = [start],
      seenTasks = new Set([start]),
      parentAgent = new Map<number, number>();
    let free = -1;
    for (let at = 0; at < queue.length && free === -1; at++) {
      const t = queue[at]!;
      for (const a of edges[t]!) {
        if (parentAgent.has(a)) continue;
        parentAgent.set(a, t);
        if (owners[a]!.size < m.capacities[a]!) {
          free = a;
          break;
        }
        for (const owner of owners[a]!)
          if (!seenTasks.has(owner)) {
            seenTasks.add(owner);
            queue.push(owner);
          }
      }
    }
    if (free === -1) continue;
    while (free !== -1) {
      const t = parentAgent.get(free);
      if (t === undefined) throw new Error('Invalid capacitated augmentation');
      const old = assignment[t]!;
      if (old !== -1) owners[old]!.delete(t);
      assignment[t] = free;
      owners[free]!.add(t);
      free = old;
    }
    matched++;
  }
  const queue = assignment.flatMap((a, t) => (a === -1 ? [t] : [])),
    left = new Set(queue),
    right = new Set<number>();
  // Alternating residual reachability from all unassigned tasks generates
  // the task side of a minimum cut, without materializing capacity slots.
  for (const queued of queue)
    for (const a of edges[queued]!) {
      if (right.has(a)) continue;
      right.add(a);
      if (owners[a]!.size !== m.capacities[a]!)
        throw new Error('Maximum matching has residual augmenting path');
      for (const t of owners[a]!)
        if (!left.has(t)) {
          left.add(t);
          queue.push(t);
        }
    }
  const neighborCapacity = [...right].reduce((sum, a) => sum + BigInt(m.capacities[a]!), 0n),
    deficiency = BigInt(left.size) - neighborCapacity,
    upper = BigInt(taskCount - left.size) + neighborCapacity;
  const observed = new Array<number>(agentCount).fill(0),
    actualNeighbors = new Set<number>();
  for (const [t, a] of assignment.entries()) {
    if (a === -1) continue;
    if (!edges[t]!.includes(a))
      throw new Error('Capacitated witness uses forbidden eligibility edge');
    observed[a]!++;
  }
  for (const t of left) for (const a of edges[t]!) actualNeighbors.add(a);
  if (
    observed.some((count, a) => count > m.capacities[a]!) ||
    observed.reduce((sum, n) => sum + n, 0) !== matched ||
    actualNeighbors.size !== right.size ||
    [...actualNeighbors].some((a) => !right.has(a)) ||
    upper !== BigInt(matched) ||
    deficiency !== BigInt(taskCount - matched)
  )
    throw new Error('Capacity matching and Hall min-cut certificate disagree');
  return {
    problemDigest: m.problemDigest,
    status:
      matched === taskCount
        ? ('all-tasks-feasible' as const)
        : ('capacity-hall-deficient' as const),
    assignment,
    matched,
    unassigned: taskCount - matched,
    maximumCardinalityProved: true as const,
    hallWitness:
      matched === taskCount
        ? null
        : {
            taskIds: [...left].sort((a, b) => a - b).map((t) => m.taskIds[t]!),
            neighborAgentIds: [...right].sort((a, b) => a - b).map((a) => m.agentIds[a]!),
            neighborCapacity: neighborCapacity.toString(),
            deficiency: deficiency.toString(),
            matchingUpperBound: upper.toString(),
          },
    scope: 'hard-mandatory-task-capacitated-eligibility' as const,
  };
}

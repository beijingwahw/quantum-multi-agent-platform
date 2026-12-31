import { createHash } from 'node:crypto';
import type { FixedIntervalEligibleAssignmentRequest } from './fixed-interval-eligible-assignment.js';
export interface FixedIntervalConflictQuboRequest {
  readonly resources: FixedIntervalEligibleAssignmentRequest['resources'];
  readonly tasks: FixedIntervalEligibleAssignmentRequest['tasks'];
  /** Pair-conflict model supports only a nonrestrictive global cap. */
  readonly maxConcurrent?: number;
  readonly maxPairChecks: number;
  readonly maxConflicts: number;
}
/** Exact integer QUBO E = -sum(w_i x_i) + sum(p_ij x_i x_j).
 * Optional tasks need at-most-one rather than exactly-one penalties. Every
 * violated conflict allows deletion of its lower-weight endpoint with a
 * strict energy decrease, even when other violated edges are present. */
export function compileFixedIntervalConflictQubo(input: FixedIntervalConflictQuboRequest) {
  const r = structuredClone(input),
    integer = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const label = (v: unknown): v is string =>
    typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
  if (
    !integer(r.resources.length, 1, 16) ||
    new Set(r.resources).size !== r.resources.length ||
    r.resources.some((x) => !label(x)) ||
    !integer(r.tasks.length, 1, 128) ||
    !integer(r.maxPairChecks, 1, 2_100_000) ||
    !integer(r.maxConflicts, 1, 200_000)
  )
    throw new RangeError('Invalid bounded fixed interval QUBO request');
  if (
    r.maxConcurrent !== undefined &&
    (!Number.isSafeInteger(r.maxConcurrent) || r.maxConcurrent !== r.resources.length)
  )
    throw new RangeError('Pair-conflict QUBO does not encode a restrictive global concurrent cap');
  const agents = new Set(r.resources),
    ids = new Set<string>();
  const vars: Array<{
    taskId: string;
    resource: string;
    start: number;
    end: number;
    weight: bigint;
  }> = [];
  for (const t of r.tasks) {
    if (
      !label(t.id) ||
      ids.has(t.id) ||
      !integer(t.start, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(t.end, t.start + 1, Number.MAX_SAFE_INTEGER) ||
      t.eligible.length > r.resources.length
    )
      throw new RangeError('Invalid or duplicate fixed interval QUBO task');
    ids.add(t.id);
    const seen = new Set<string>();
    for (const e of t.eligible) {
      if (!agents.has(e.resource) || seen.has(e.resource) || !Number.isSafeInteger(e.value))
        throw new RangeError('Invalid fixed interval QUBO eligibility/value');
      seen.add(e.resource);
      vars.push({
        taskId: t.id,
        resource: e.resource,
        start: t.start,
        end: t.end,
        weight: BigInt(e.value),
      });
    }
  }
  const scope =
    'exact-integer-optional-interval-conflict-qubo-ground-feasibility-not-analog-or-quantum-speedup' as const;
  const modelDigest = createHash('sha256')
    .update(JSON.stringify([r.resources, r.tasks]))
    .digest('hex');
  const common = { scope, modelDigest, quantumAdvantageClaimAllowed: false as const };
  let pairChecks = 0,
    uniform = 0n;
  const conflicts: Array<{
    i: number;
    j: number;
    reason: 'same-task' | 'same-resource-overlap';
    coefficient: string;
    deletionMargin: string;
  }> = [];
  for (const [i, a] of vars.entries())
    for (let j = i + 1; j < vars.length; j++) {
      if (pairChecks === r.maxPairChecks)
        return { ...common, status: 'budget-exhausted' as const, certificate: null };
      pairChecks++;
      const b = vars[j]!,
        reason =
          a.taskId === b.taskId
            ? 'same-task'
            : a.resource === b.resource && a.start < b.end && b.start < a.end
              ? 'same-resource-overlap'
              : null;
      if (reason === null) continue;
      if (conflicts.length === r.maxConflicts)
        return { ...common, status: 'budget-exhausted' as const, certificate: null };
      const low = a.weight < b.weight ? a.weight : b.weight,
        coefficient = low >= 0n ? low + 1n : 0n;
      if (coefficient > uniform) uniform = coefficient;
      conflicts.push({
        i,
        j,
        reason,
        coefficient: coefficient.toString(),
        deletionMargin: (coefficient - low).toString(),
      });
    }
  return {
    ...common,
    status: 'certified-exact' as const,
    certificate: {
      variables: vars.map((v, i) => ({
        i,
        taskId: v.taskId,
        resource: v.resource,
        start: v.start,
        end: v.end,
        linearCoefficient: (-v.weight).toString(),
      })),
      conflicts,
      pairChecks,
      uniformSufficientPenalty: uniform.toString(),
      constant: '0',
      guaranteedMinimumDeletionMargin: conflicts.length ? '1' : null,
      allGroundStatesFeasible: true as const,
    },
  };
}

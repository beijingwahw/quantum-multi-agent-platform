import { createHash } from 'node:crypto';
import type {
  FixedIntervalConflictQuboRequest,
  compileFixedIntervalConflictQubo,
} from './fixed-interval-conflict-qubo.js';
export type FixedIntervalConflictQuboReport = ReturnType<typeof compileFixedIntervalConflictQubo>;
/** Reconstruct the original eligible-variable population and conflict graph,
 * verify exact terms and strict deletion inequalities without running the compiler. */
export function verifyFixedIntervalConflictQubo(
  input: FixedIntervalConflictQuboRequest,
  claimed: FixedIntervalConflictQuboReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    c = structuredClone(claimed),
    scope = 'independent-exact-interval-qubo-conflict-and-ground-feasibility-replay' as const;
  if (!Number.isSafeInteger(maxReplayWork) || maxReplayWork < 1 || maxReplayWork > 2_103_000)
    throw new RangeError('Invalid bounded interval QUBO replay');
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  if (
    r.maxConcurrent !== undefined &&
    (!Number.isSafeInteger(r.maxConcurrent) || r.maxConcurrent !== r.resources.length)
  )
    return mismatch('pair-conflict proof does not encode restrictive global concurrency');
  const exhausted = () => ({ status: 'replay-work-exhausted' as const, scope, certificate: null });
  if (c.status !== 'certified-exact')
    return { status: 'unproved-claimed-compilation' as const, scope, certificate: null };
  const p = c.certificate;
  const labels = (s: unknown): s is string =>
    typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
  const resources = new Set(r.resources),
    ids = new Set<string>();
  if (
    r.resources.length < 1 ||
    r.resources.length > 16 ||
    resources.size !== r.resources.length ||
    r.resources.some((x) => !labels(x)) ||
    r.tasks.length < 1 ||
    r.tasks.length > 128
  )
    throw new RangeError('Invalid original interval QUBO population');
  const expected: Array<{
    taskId: string;
    resource: string;
    start: number;
    end: number;
    value: bigint;
  }> = [];
  for (const t of r.tasks) {
    if (
      !labels(t.id) ||
      ids.has(t.id) ||
      !Number.isSafeInteger(t.start) ||
      t.start < 0 ||
      !Number.isSafeInteger(t.end) ||
      t.end <= t.start ||
      t.eligible.length > r.resources.length
    )
      throw new RangeError('Invalid original interval QUBO task');
    ids.add(t.id);
    const seen = new Set<string>();
    for (const e of t.eligible) {
      if (!resources.has(e.resource) || seen.has(e.resource) || !Number.isSafeInteger(e.value))
        throw new RangeError('Invalid original interval QUBO resource');
      seen.add(e.resource);
      expected.push({
        taskId: t.id,
        resource: e.resource,
        start: t.start,
        end: t.end,
        value: BigInt(e.value),
      });
    }
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r.resources, r.tasks]))
    .digest('hex');
  const exactFlag = (x: unknown, expected: boolean) => x === expected;
  if (
    c.modelDigest !== digest ||
    p.variables.length !== expected.length ||
    p.constant !== '0' ||
    !exactFlag(p.allGroundStatesFeasible, true) ||
    !exactFlag(c.quantumAdvantageClaimAllowed, false) ||
    p.conflicts.length > r.maxConflicts
  )
    return mismatch('original model digest or exact variable population');
  let work = 0,
    pairChecks = 0,
    conflictIndex = 0,
    maximum = 0n;
  for (const [i, v] of p.variables.entries()) {
    if (work === maxReplayWork) return exhausted();
    work++;
    const e = expected[i]!;
    if (
      v.i !== i ||
      v.taskId !== e.taskId ||
      v.resource !== e.resource ||
      v.start !== e.start ||
      v.end !== e.end ||
      v.linearCoefficient !== (-e.value).toString()
    )
      return mismatch('original exact linear term');
  }
  for (const [i, a] of expected.entries())
    for (let j = i + 1; j < expected.length; j++) {
      if (work === maxReplayWork) return exhausted();
      work++;
      pairChecks++;
      const b = expected[j]!,
        sameTask = a.taskId === b.taskId,
        overlap = Math.max(a.start, b.start) < Math.min(a.end, b.end);
      if (!sameTask && !(a.resource === b.resource && overlap)) continue;
      const edge = p.conflicts[conflictIndex++];
      const low = a.value < b.value ? a.value : b.value,
        penalty = low + 1n > 0n ? low + 1n : 0n;
      if (
        edge?.i !== i ||
        edge.j !== j ||
        edge.reason !== (sameTask ? 'same-task' : 'same-resource-overlap') ||
        edge.coefficient !== penalty.toString() ||
        edge.deletionMargin !== (penalty - low).toString() ||
        penalty - low < 1n
      )
        return mismatch('missing or forged conflict edge or strict deletion inequality');
      if (penalty > maximum) maximum = penalty;
    }
  if (
    conflictIndex !== p.conflicts.length ||
    pairChecks !== p.pairChecks ||
    pairChecks > r.maxPairChecks ||
    p.uniformSufficientPenalty !== maximum.toString() ||
    p.guaranteedMinimumDeletionMargin !== (conflictIndex ? '1' : null)
  )
    return mismatch('conflict count, work or uniform penalty summary');
  return {
    status: 'verified-exact' as const,
    scope,
    certificate: {
      modelDigest: digest,
      variables: expected.length,
      conflicts: conflictIndex,
      pairChecks,
      replayWork: work,
      allGroundStatesFeasible: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}

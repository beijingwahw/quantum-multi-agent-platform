import { createHash } from 'node:crypto';
import { verifyDynamicLoopDeadlineAdaptivePolicy } from '../../research/dynamic-loop-deadline-adaptive-policy-replay.js';
import type {
  DynamicLoopAdaptiveDeadlineArtifactRequest,
  compileDynamicLoopAdaptiveDeadlineArtifact,
} from './dynamic-loop-adaptive-deadline-artifact.js';
export type DynamicLoopAdaptiveDeadlineArtifactReport = ReturnType<
  typeof compileDynamicLoopAdaptiveDeadlineArtifact
>;
type State = { representativeId: string; remainingIterations: number; remainingSwaps: number };
/** Independently traverse the declared outcome closure by decreasing
 * remaining iteration count, checking actual selected repair and
 * continue/complete/withhold semantics of each lookup row. */
export function verifyDynamicLoopAdaptiveDeadlineArtifact(
  input: DynamicLoopAdaptiveDeadlineArtifactRequest,
  claimed: DynamicLoopAdaptiveDeadlineArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.policy.model;
  if (
    !Number.isSafeInteger(r.maxReachableRows) ||
    r.maxReachableRows < 1 ||
    r.maxReachableRows > 100000
  )
    throw new RangeError('Invalid bounded adaptive table replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDynamicLoopDeadlineAdaptivePolicy(r.policy, c.adaptivePolicyProof),
    d = c.adaptivePolicyProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!v.certificate || Object.is(d, null))
    return mismatch('independent adaptive Bellman replay withheld');
  const roots = m.initial.map((x) => ({
      representativeId: x.representativeId,
      remainingIterations: r.policy.maximumIterations,
      remainingSwaps: r.policy.maximumSwaps,
    })),
    key = (x: State) => JSON.stringify(x),
    ids = new Map(m.representatives.map((x, i) => [x.id, i])),
    map = new Map(c.rows.map((x) => [key(x.state), x])),
    seen = new Set<string>(),
    stack = [...roots];
  if (
    c.rows.length > r.maxReachableRows ||
    map.size !== c.rows.length ||
    JSON.stringify(c.initialStates) !== JSON.stringify(roots)
  )
    return mismatch('complete adaptive root/table population differs');
  while (stack.length) {
    const state = stack.pop()!,
      k = key(state);
    if (seen.has(k)) continue;
    seen.add(k);
    if (seen.size > r.maxReachableRows) return mismatch('reachable table exceeds cap');
    const row = map.get(k),
      i = ids.get(state.representativeId)!;
    if (!row) return mismatch('missing reachable decision row');
    const rep = m.representatives[i]!,
      choices = d.decisions[state.remainingIterations - 1]![i]![state.remainingSwaps]!;
    if (row.actions.length !== rep.outcomes.length)
      return mismatch('incomplete declared outcome population');
    for (const [j, o] of rep.outcomes.entries()) {
      const a = o.alternatives[choices[j]!]!,
        cost = rep.bodySwaps + a.repair.length,
        budget = state.remainingSwaps - cost,
        h = state.remainingIterations - 1;
      let action:
          | 'withhold-insufficient-SWAP-budget'
          | 'complete'
          | 'continue'
          | 'withhold-iteration-deadline',
        next: State | null = null;
      if (budget < 0) action = 'withhold-insufficient-SWAP-budget';
      else if (a.nextRepresentativeId === null) action = 'complete';
      else if (h === 0) action = 'withhold-iteration-deadline';
      else {
        action = 'continue';
        next = {
          representativeId: a.nextRepresentativeId,
          remainingIterations: h,
          remainingSwaps: budget,
        };
        stack.push(next);
      }
      if (
        JSON.stringify(row.actions[j]) !==
        JSON.stringify({
          outcomeId: o.id,
          alternativeId: a.id,
          declaredRepair: a.repair,
          declaredTotalIterationSwaps: cost,
          action,
          next,
        })
      )
        return mismatch('precompiled outcome action differs');
    }
  }
  if (seen.size !== map.size) return mismatch('unreachable or duplicate lookup row');
  const ordered = [...c.rows].sort((a, b) =>
      key(a.state) < key(b.state) ? -1 : key(a.state) > key(b.state) ? 1 : 0,
    ),
    digest = createHash('sha256')
      .update(JSON.stringify([r, roots, ordered, v.certificate]))
      .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.independentAdaptivePolicyReplay,
      c.rows,
      c.maximumJointSuccess,
      c.runtimeRecompilationRequired,
      c.hardwareExecuted,
    ]) !== JSON.stringify([digest, v, ordered, v.certificate.maximumJointSuccess, false, false])
  )
    return mismatch('adaptive table digest or finite success differs');
  return {
    status: 'verified-dynamic-loop-adaptive-deadline-artifact' as const,
    certificate: {
      artifactDigest: digest,
      reachableRows: seen.size,
      maximumJointSuccess: v.certificate.maximumJointSuccess,
      hardwareExecuted: false as const,
    },
  };
}

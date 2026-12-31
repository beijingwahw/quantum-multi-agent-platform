import { createHash } from 'node:crypto';
import { verifyProjectiveQpeAdaptiveRestartPolicy } from '../../research/projective-qpe-adaptive-restart-policy-replay.js';
import type {
  ProjectiveQpeAdaptiveRestartArtifactRequest,
  compileProjectiveQpeAdaptiveRestartArtifact,
} from './projective-qpe-adaptive-restart-artifact.js';
export type ProjectiveQpeAdaptiveRestartArtifactReport = ReturnType<
  typeof compileProjectiveQpeAdaptiveRestartArtifact
>;
type State = { remainingAttempts: number; remainingTicks: number };
/** Independently traverse the declared reachable lookup closure, validating
 * every explicit stop/transition and selected plan against policy evidence. */
export function verifyProjectiveQpeAdaptiveRestartArtifact(
  input: ProjectiveQpeAdaptiveRestartArtifactRequest,
  claimed: ProjectiveQpeAdaptiveRestartArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.policy.fixedPlanMenu.deadline;
  if (
    !Number.isSafeInteger(r.maximumReachableRows) ||
    r.maximumReachableRows < 1 ||
    r.maximumReachableRows > 100000
  )
    throw new RangeError('Invalid QPE restart artifact replay bound');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyProjectiveQpeAdaptiveRestartPolicy(r.policy, c.policyProof),
    policy = c.policyProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(policy, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentPolicyReplay)
  )
    return mismatch('adaptive restart policy proof differs');
  const plans = policy.fixedPlanProof.certificate.rows,
    root = { remainingAttempts: d.maximumAttempts, remainingTicks: d.deadlineTicks },
    key = (x: State) => x.remainingAttempts + ':' + x.remainingTicks,
    map = new Map(c.rows.map((x) => [key(x.state), x])),
    stack = [root],
    seen = new Set<string>();
  if (
    map.size !== c.rows.length ||
    map.size > r.maximumReachableRows ||
    JSON.stringify(root) !== JSON.stringify(c.root)
  )
    return mismatch('root or complete row population differs');
  while (stack.length) {
    const state = stack.pop()!,
      k = key(state);
    if (seen.has(k)) continue;
    seen.add(k);
    if (seen.size > r.maximumReachableRows) return mismatch('reachable row cap exceeded');
    const row = map.get(k),
      layer = policy.table[state.remainingAttempts - 1]!,
      value = layer.values[state.remainingTicks]!;
    if (!row) return mismatch('missing reachable restart row');
    if (BigInt(value.numerator) === 0n) {
      if (
        JSON.stringify(row) !==
        JSON.stringify({
          state,
          value,
          action: 'withhold-no-qualified-success',
          planIndex: null,
          filterIds: [],
          qualifiedCompletionTicks: null,
          qualifiedCompletionWithinDeadline: false,
          failures: [],
        })
      )
        return mismatch('zero-value state withholds all execution');
      continue;
    }
    const index = layer.selectedPlanIndices[state.remainingTicks]!,
      plan = plans[index]!,
      report = plan.proof.certificate,
      expected = report.attemptFailures.map((x) => {
        const budget = state.remainingTicks - x.ticks,
          a = state.remainingAttempts - 1;
        let action: string,
          next: State | null = null;
        if (budget < 0) action = 'withhold-deadline';
        else if (a === 0) action = 'withhold-attempt-budget';
        else {
          action = 'restart';
          next = { remainingAttempts: a, remainingTicks: budget };
          stack.push(next);
        }
        return { stageId: x.stageId, ticks: x.ticks, probability: x.probability, action, next };
      });
    if (
      JSON.stringify(row) !==
      JSON.stringify({
        state,
        value,
        action: 'start-declared-plan',
        planIndex: index,
        filterIds: plan.order.map((i) => d.ledger.filters[i]!.id),
        qualifiedCompletionTicks: report.attemptQualifiedTicks,
        qualifiedCompletionWithinDeadline: report.attemptQualifiedTicks <= state.remainingTicks,
        failures: expected,
      })
    )
      return mismatch('selected restart plan or failure transition differs');
  }
  if (seen.size !== map.size) return mismatch('unreachable extra rows');
  const ordered = [...c.rows].sort(
      (x, y) =>
        x.state.remainingAttempts - y.state.remainingAttempts ||
        x.state.remainingTicks - y.state.remainingTicks,
    ),
    digest = createHash('sha256')
      .update(JSON.stringify([r, root, ordered, v.certificate]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.rows,
      c.artifactDigest,
      c.maximumJointSuccess,
      c.minimumJointSuccessEstablished,
      c.independentStationaryRestartsRequired,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-projective-QPE-adaptive-restart-artifact',
      'verified-finite-projective-QPE-adaptive-restart-lookup',
      ordered,
      digest,
      v.certificate.maximumJointSuccess,
      v.certificate.minimumJointSuccessEstablished,
      true,
      false,
    ])
  )
    return mismatch('lookup digest or exact success claim differs');
  return {
    status: 'verified-projective-QPE-adaptive-restart-artifact' as const,
    certificate: {
      artifactDigest: digest,
      reachableRows: seen.size,
      maximumJointSuccess: v.certificate.maximumJointSuccess,
      hardwareExecuted: false as const,
    },
  };
}

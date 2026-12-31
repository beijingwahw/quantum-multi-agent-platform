import { createHash } from 'node:crypto';
import { verifyProjectiveQpeAdaptiveResourcePolicy } from '../../research/projective-qpe-adaptive-resource-policy-replay.js';
import type {
  ProjectiveQpeAdaptiveResourceArtifactRequest,
  compileProjectiveQpeAdaptiveResourceArtifact,
} from './projective-qpe-adaptive-resource-artifact.js';
export type ProjectiveQpeAdaptiveResourceArtifactReport = ReturnType<
  typeof compileProjectiveQpeAdaptiveResourceArtifact
>;
type State = { remainingAttempts: number; remainingTicks: number; remainingQubitTicks: number };
export function verifyProjectiveQpeAdaptiveResourceArtifact(
  input: ProjectiveQpeAdaptiveResourceArtifactRequest,
  claimed: ProjectiveQpeAdaptiveResourceArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    d = r.policy.fixedPlanMenu.deadline,
    l = d.ledger;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  if (
    !Number.isSafeInteger(r.maximumReachableRows) ||
    r.maximumReachableRows < 1 ||
    r.maximumReachableRows > 100000
  )
    return mismatch('Invalid original reachable state cap');
  const replay = verifyProjectiveQpeAdaptiveResourcePolicy(
      r.policy,
      c.policyProof,
      r.maxIndependentWork,
    ),
    policy = c.policyProof.certificate;
  if (
    !replay.certificate ||
    Object.is(policy, null) ||
    JSON.stringify(replay) !== JSON.stringify(c.independentPolicyReplay)
  )
    return mismatch('Original independent hard resource policy withheld');
  const root = {
    remainingAttempts: d.maximumAttempts,
    remainingTicks: d.deadlineTicks,
    remainingQubitTicks: r.policy.maximumQubitTicks,
  };
  const key = (x: State) =>
    x.remainingAttempts + ':' + x.remainingTicks + ':' + x.remainingQubitTicks;
  const stack = [root],
    seen = new Set([key(root)]),
    rows = [];
  const width = r.policy.maximumQubitTicks + 1,
    plans = policy.fixedPlanProof.certificate.rows;
  const volume = (x: { ticks: number; physicalQubits: number }) =>
    BigInt(x.ticks) * BigInt(x.physicalQubits);
  while (stack.length) {
    const state = stack.pop()!,
      layer = policy.table[state.remainingAttempts - 1]!,
      ix = state.remainingTicks * width + state.remainingQubitTicks,
      value = layer.values[ix]!,
      choice = layer.selectedPlanIndices[ix];
    if (choice === undefined) return mismatch('Original policy lookup state missing');
    if (choice === null) {
      rows.push({
        state,
        value,
        action: 'withhold-no-qualified-success',
        planIndex: null,
        filterIds: [],
        qualifiedCompletionTicks: null,
        qualifiedQubitTicks: null,
        qualifiedWithinDeadline: false,
        qualifiedWithinVolume: false,
        failures: [],
      });
      continue;
    }
    const plan = plans[choice]!,
      a = plan.proof.certificate,
      cost = (k: number) =>
        volume(l.preparation) +
        plan.order.slice(0, k).reduce((sum, j) => sum + volume(l.filters[j]!.resources), 0n) +
        (k > plan.order.length ? volume(l.phaseEstimation) : 0n),
      full = cost(plan.order.length + 1),
      failures = [];
    for (let i = 0; i < a.attemptFailures.length; i++) {
      const f = a.attemptFailures[i]!,
        v = cost(i + 1),
        positive = BigInt(f.probability.numerator) > 0n;
      if (positive && v > BigInt(state.remainingQubitTicks))
        return mismatch('Positive original outcome exceeds remaining hard cap');
      const next =
        positive && state.remainingAttempts > 1 && f.ticks <= state.remainingTicks
          ? {
              remainingAttempts: state.remainingAttempts - 1,
              remainingTicks: state.remainingTicks - f.ticks,
              remainingQubitTicks: state.remainingQubitTicks - Number(v),
            }
          : null;
      if (next && !seen.has(key(next))) {
        if (seen.size >= r.maximumReachableRows)
          return mismatch('Claimed lookup exceeds original reachable cap');
        seen.add(key(next));
        stack.push(next);
      }
      failures.push({
        stageId: f.stageId,
        ticks: f.ticks,
        qubitTicks: String(v),
        probability: f.probability,
        action: !positive
          ? 'zero-probability'
          : f.ticks > state.remainingTicks
            ? 'withhold-deadline'
            : next
              ? 'restart'
              : 'withhold-attempt-budget',
        next,
      });
    }
    rows.push({
      state,
      value,
      action: 'start-declared-plan',
      planIndex: choice,
      filterIds: plan.order.map((j) => l.filters[j]!.id),
      qualifiedCompletionTicks: a.attemptQualifiedTicks,
      qualifiedQubitTicks: String(full),
      qualifiedWithinDeadline: a.attemptQualifiedTicks <= state.remainingTicks,
      qualifiedWithinVolume: full <= BigInt(state.remainingQubitTicks),
      failures,
    });
  }
  rows.sort(
    (a, b) =>
      a.state.remainingAttempts - b.state.remainingAttempts ||
      a.state.remainingTicks - b.state.remainingTicks ||
      a.state.remainingQubitTicks - b.state.remainingQubitTicks,
  );
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, root, rows, replay.certificate]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-projective-QPE-resource-restart-artifact') ||
    !Object.is(p.scope, 'verified-finite-projective-QPE-pathwise-resource-restart-lookup') ||
    JSON.stringify([
      c.root,
      c.rows,
      c.artifactDigest,
      c.maximumJointSuccess,
      c.minimumJointSuccessEstablished,
      c.hardPathwiseQubitTickCapEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        root,
        rows,
        artifactDigest,
        replay.certificate.maximumJointSuccess,
        replay.certificate.minimumJointSuccessEstablished,
        true,
        false,
      ])
  )
    return mismatch('Original reachable hard resource lookup, root, scope or digest differs');
  return {
    status: 'verified-projective-QPE-resource-restart-artifact' as const,
    certificate: {
      artifactDigest,
      maximumJointSuccess: replay.certificate.maximumJointSuccess,
      minimumJointSuccessEstablished: replay.certificate.minimumJointSuccessEstablished,
      hardwareExecuted: false as const,
    },
  };
}
